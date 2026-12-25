import type {
  MinigameAward,
  MinigamePlayer,
  MinigameServerContext,
  MinigameServerPlugin,
  MinigameSettingsValues,
} from "../../sdk"
import {
  AQUARIUM_BADGE_PATHS,
  AQUARIUM_ITEMS_BY_CATEGORY,
  getAquariumItem,
  isAquariumItemId,
  type AquariumCatalogItem,
  type AquariumItemCategory,
  type AquariumItemId,
} from "./catalog"
import { classAquariumManifest } from "./manifest"

export const DECOR_CAP = 20

export const SMALL_CAP = 26

export const BIG_CAP = 14

export const PROTECTED_NEWEST_SMALL = 12

export const SHARK_PATROL_DURATION_MS = 2200

export const DECOR_ONLY_WATER_THRESHOLD = 0.25

const DEFAULT_PICK_EVERY = 3
const DEFAULT_TOTAL_QUESTIONS = 8
const MIN_WATER_DELTA = 0.005
const MAX_WATER_DELTA = 0.2
const MIN_TARGET_ANSWERS = 4
const OVERCHARGE_MULTIPLIER = 0.5
const OFFER_CHOICE_COUNT = 3

const PACE_MULTIPLIERS: Readonly<Record<string, number>> = {
  fast: 0.7,
  normal: 1.0,
  relaxed: 1.4,
}

export type AquariumOfferTier = AquariumItemCategory

export interface AquariumContributor {
  clientId: string
  username: string
  avatar?: string
  accessory?: string
}

export interface AquariumTankItem {
  id: string
  itemId: AquariumItemId
  category: AquariumItemCategory
  x: number
  y: number
  z: number
  scale: number
  phase: number
  addedAt: number
  addedBy: AquariumContributor
}

export interface AquariumOffer {
  offerId: string
  tier: AquariumOfferTier
  choices: AquariumItemId[]
  createdAt: number
}

export interface AquariumOfferPayload extends AquariumOffer {
  restored: boolean
}

export interface AquariumPlayerProgress {
  correctCount: number
  correctSinceSmallPick: number
  roundsCompleted: number
  decorAdded: number
  crittersAdded: number
  bigAdded: number
  pendingOffers: AquariumOffer[]
  lastOfferedIds: AquariumItemId[]
}

export interface ClassAquariumSession {
  waterLevel: number
  reefOvercharge: number
  items: AquariumTankItem[]
  openOceanCount: number
  sharkGulps: number
  sharkPatrolActive: boolean
  activePatrolTargetIds: string[]
  reefFullEmitted: boolean
  nextItemSeq: number
  nextOfferSeq: number
  nextSharkSeq: number
  playersByClient: Record<string, AquariumPlayerProgress | undefined>
}

export interface ClassAquariumStateSnapshot {
  waterLevel: number
  reefOvercharge: number
  items: AquariumTankItem[]
  openOceanCount: number
  sharkGulps: number
  sharkPatrolActive: boolean
  activePatrolTargetIds: string[]
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const resolvePickEvery = (settings: Readonly<MinigameSettingsValues>): number => {
  const raw = settings.pickEvery

  if (raw === "2" || raw === 2) {
    return 2
  }

  if (raw === "5" || raw === 5) {
    return 5
  }

  return DEFAULT_PICK_EVERY
}

const resolvePaceMultiplier = (
  settings: Readonly<MinigameSettingsValues>,
): number => {
  const raw = settings.fillPace

  if (typeof raw === "string" && Object.hasOwn(PACE_MULTIPLIERS, raw)) {
    return PACE_MULTIPLIERS[raw] ?? 1.0
  }

  return 1.0
}

const resolveSharkPatrolEnabled = (
  settings: Readonly<MinigameSettingsValues>,
): boolean => {
  const raw = settings.sharkPatrol

  if (typeof raw === "boolean") {
    return raw
  }

  return true
}

const createEmptySession = (): ClassAquariumSession => ({
  waterLevel: 0,
  reefOvercharge: 0,
  items: [],
  openOceanCount: 0,
  sharkGulps: 0,
  sharkPatrolActive: false,
  activePatrolTargetIds: [],
  reefFullEmitted: false,
  nextItemSeq: 1,
  nextOfferSeq: 1,
  nextSharkSeq: 1,
  playersByClient: {},
})

const resetSessionInPlace = (session: ClassAquariumSession): void => {
  session.waterLevel = 0
  session.reefOvercharge = 0
  session.items = []
  session.openOceanCount = 0
  session.sharkGulps = 0
  session.sharkPatrolActive = false
  session.activePatrolTargetIds = []
  session.reefFullEmitted = false
  session.nextItemSeq = 1
  session.nextOfferSeq = 1
  session.nextSharkSeq = 1
  session.playersByClient = {}
}

const ensurePlayerProgress = (
  session: ClassAquariumSession,
  clientId: string,
): AquariumPlayerProgress => {
  const existing = session.playersByClient[clientId]

  if (existing !== undefined) {
    return existing
  }

  const created: AquariumPlayerProgress = {
    correctCount: 0,
    correctSinceSmallPick: 0,
    roundsCompleted: 0,
    decorAdded: 0,
    crittersAdded: 0,
    bigAdded: 0,
    pendingOffers: [],
    lastOfferedIds: [],
  }

  session.playersByClient[clientId] = created

  return created
}

const toContributor = (player: MinigamePlayer): AquariumContributor => ({
  clientId: player.clientId,
  username: player.username,
  avatar: player.avatar,
  accessory: player.accessory,
})

export const buildAquariumSnapshot = (
  session: ClassAquariumSession,
): ClassAquariumStateSnapshot => ({
  waterLevel: session.waterLevel,
  reefOvercharge: session.reefOvercharge,
  items: session.items.map((item) => ({
    ...item,
    addedBy: { ...item.addedBy },
  })),
  openOceanCount: session.openOceanCount,
  sharkGulps: session.sharkGulps,
  sharkPatrolActive: session.sharkPatrolActive,
  activePatrolTargetIds: [...session.activePatrolTargetIds],
})

const shuffleCopy = <T>(items: readonly T[]): T[] => {
  const copy = [...items]

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const current = copy[index]
    const target = copy[swapIndex]

    if (current !== undefined && target !== undefined) {
      copy[index] = target
      copy[swapIndex] = current
    }
  }

  return copy
}

const pickUniqueIds = (
  pool: readonly AquariumCatalogItem[],
  count: number,
  avoid: ReadonlySet<AquariumItemId>,
): AquariumItemId[] => {
  const fresh = shuffleCopy(pool.filter((item) => !avoid.has(item.id)))
  const repeats = shuffleCopy(pool.filter((item) => avoid.has(item.id)))
  const ordered = [...fresh, ...repeats]
  const picked: AquariumItemId[] = []

  for (const item of ordered) {
    if (picked.length >= count) {
      break
    }

    if (!picked.includes(item.id)) {
      picked.push(item.id)
    }
  }

  return picked
}

const buildOfferChoices = (
  tier: AquariumOfferTier,
  lastOfferedIds: readonly AquariumItemId[],
  decorRatioLow: boolean,
): AquariumItemId[] => {
  const avoid = new Set<AquariumItemId>(lastOfferedIds)

  if (tier === "decor") {
    return pickUniqueIds(
      AQUARIUM_ITEMS_BY_CATEGORY.decor,
      OFFER_CHOICE_COUNT,
      avoid,
    )
  }

  if (tier === "big") {
    return pickUniqueIds(
      AQUARIUM_ITEMS_BY_CATEGORY.big,
      OFFER_CHOICE_COUNT,
      avoid,
    )
  }

  // Mix 2 small critters + 1 decor when the reef benefits from greenery, or 3 small critters.
  const includeDecor = decorRatioLow || Math.random() < 0.45

  if (includeDecor) {
    const smallChoices = pickUniqueIds(
      AQUARIUM_ITEMS_BY_CATEGORY.small,
      2,
      avoid,
    )
    const decorChoice = pickUniqueIds(
      AQUARIUM_ITEMS_BY_CATEGORY.decor,
      1,
      avoid,
    )

    return shuffleCopy([...smallChoices, ...decorChoice])
  }

  return pickUniqueIds(
    AQUARIUM_ITEMS_BY_CATEGORY.small,
    OFFER_CHOICE_COUNT,
    avoid,
  )
}

const enqueueOffer = (
  session: ClassAquariumSession,
  progress: AquariumPlayerProgress,
  tier: AquariumOfferTier,
): AquariumOffer => {
  const decorCount = session.items.filter(
    (item) => item.category === "decor",
  ).length
  const decorRatioLow = decorCount < 6 && decorCount < DECOR_CAP
  const choices = buildOfferChoices(
    tier,
    progress.lastOfferedIds,
    decorRatioLow,
  )
  const offer: AquariumOffer = {
    offerId: `offer-${session.nextOfferSeq}`,
    tier,
    choices,
    createdAt: Date.now(),
  }

  session.nextOfferSeq += 1
  progress.lastOfferedIds = [...choices]
  progress.pendingOffers.push(offer)

  return offer
}

const emitHeadOffer = (
  ctx: MinigameServerContext<ClassAquariumSession>,
  player: MinigamePlayer,
  restored: boolean,
): void => {
  const progress = ctx.sessionState.playersByClient[player.clientId]
  const head = progress?.pendingOffers.at(0)

  if (head === undefined) {
    ctx.emitToPlayer(player.id, "offer", null)

    return
  }

  const payload: AquariumOfferPayload = {
    ...head,
    choices: [...head.choices],
    restored,
  }

  ctx.emitToPlayer(player.id, "offer", payload)
}

const computeSpawnPlacement = (
  item: AquariumCatalogItem,
  waterLevel: number,
  existingItems: readonly AquariumTankItem[],
): { x: number; y: number; z: number; scale: number; phase: number } => {
  const rand = (min: number, max: number): number =>
    min + Math.random() * (max - min)

  let x = rand(0.14, 0.86)
  const lastSameCategory = [...existingItems]
    .reverse()
    .find((entry) => entry.category === item.category)

  // Nudge away from the previous spawn so additions spread visually across the tank.
  if (
    lastSameCategory !== undefined &&
    Math.abs(lastSameCategory.x - x) < 0.14
  ) {
    x = clamp(
      x + (lastSameCategory.x > 0.5 ? -0.24 : 0.24),
      0.12,
      0.88,
    )
  }

  const phase = rand(0, Math.PI * 2)

  if (
    item.category === "decor" ||
    item.motion === "chest" ||
    item.motion === "crawl"
  ) {
    return {
      x,
      y: 0,
      z: rand(0.2, 0.84),
      scale: rand(0.9, 1.12),
      phase,
    }
  }

  if (item.category === "big") {
    const maxY = Math.max(0.32, Math.min(0.78, waterLevel - 0.14))

    return {
      x: clamp(x, 0.18, 0.82),
      y: rand(0.24, maxY),
      z: rand(0.22, 0.76),
      scale: rand(0.94, 1.08),
      phase,
    }
  }

  const maxSmallY = Math.max(0.26, Math.min(0.84, waterLevel - 0.1))

  return {
    x,
    y: rand(0.16, maxSmallY),
    z: rand(0.2, 0.82),
    scale: rand(0.86, 1.08),
    phase,
  }
}

export const computeWaterDelta = (
  activePlayers: number,
  totalQuestions: number,
  paceMultiplier: number,
): number => {
  const safePlayers = Math.max(1, activePlayers)
  const safeQuestions = Math.max(1, totalQuestions)
  const targetAnswers = Math.max(
    MIN_TARGET_ANSWERS,
    safePlayers * safeQuestions * paceMultiplier,
  )

  return clamp(1 / targetAnswers, MIN_WATER_DELTA, MAX_WATER_DELTA)
}

const retireOldestByCategory = (
  session: ClassAquariumSession,
  category: "decor" | "big",
  cap: number,
): void => {
  const matches = session.items.filter((item) => item.category === category)

  if (matches.length <= cap) {
    return
  }

  const [oldest] = matches

  session.items = session.items.filter((item) => item.id !== oldest.id)
}

const runCrowdingControl = (
  ctx: MinigameServerContext<ClassAquariumSession>,
): void => {
  const { sessionState } = ctx

  retireOldestByCategory(sessionState, "decor", DECOR_CAP)
  retireOldestByCategory(sessionState, "big", BIG_CAP)

  const smallItems = sessionState.items.filter(
    (item) => item.category === "small",
  )

  if (smallItems.length <= SMALL_CAP) {
    return
  }

  const protectedIds = new Set(
    smallItems.slice(-PROTECTED_NEWEST_SMALL).map((item) => item.id),
  )
  const activeTargetIds = new Set(sessionState.activePatrolTargetIds)
  const eligible = smallItems.filter(
    (item) => !protectedIds.has(item.id) && !activeTargetIds.has(item.id),
  )

  if (eligible.length === 0) {
    return
  }

  const sharkEnabled = resolveSharkPatrolEnabled(ctx.settings)

  if (sharkEnabled) {
    if (sessionState.sharkPatrolActive) {
      return
    }

    const overflow = smallItems.length - SMALL_CAP
    const targetCount = Math.min(
      eligible.length,
      Math.min(3, Math.max(2, overflow + 1)),
    )
    const targetIds = eligible.slice(0, targetCount).map((item) => item.id)

    if (targetIds.length === 0) {
      return
    }

    const sharkId = `shark-${sessionState.nextSharkSeq}`

    sessionState.nextSharkSeq += 1
    sessionState.sharkPatrolActive = true
    sessionState.activePatrolTargetIds = targetIds

    ctx.emitToHost("shark-patrol", {
      sharkId,
      targetIds: [...targetIds],
    })

    ctx.setTimeout(SHARK_PATROL_DURATION_MS, () => {
      const targetSet = new Set(targetIds)
      const beforeCount = sessionState.items.length

      sessionState.items = sessionState.items.filter(
        (item) => !targetSet.has(item.id),
      )

      const removedCount = beforeCount - sessionState.items.length

      sessionState.sharkGulps += removedCount
      sessionState.sharkPatrolActive = false
      sessionState.activePatrolTargetIds = []
      ctx.emitToHost("state", buildAquariumSnapshot(sessionState))
    })

    return
  }

  const overflow = smallItems.length - SMALL_CAP
  const removeCount = Math.min(eligible.length, Math.min(2, Math.max(1, overflow)))
  const removedIds = eligible.slice(0, removeCount).map((item) => item.id)

  if (removedIds.length === 0) {
    return
  }

  const removeSet = new Set(removedIds)

  sessionState.items = sessionState.items.filter(
    (item) => !removeSet.has(item.id),
  )
  sessionState.openOceanCount += removedIds.length
  ctx.emitToHost("open-ocean", {
    removedIds,
    openOceanCount: sessionState.openOceanCount,
  })
}

const parsePickPayload = (
  payload: unknown,
): { offerId: string; itemId: AquariumItemId } | null => {
  if (!isRecord(payload)) {
    return null
  }

  const { offerId, itemId } = payload

  if (typeof offerId !== "string" || typeof itemId !== "string") {
    return null
  }

  if (!isAquariumItemId(itemId)) {
    return null
  }

  return { offerId, itemId }
}

const parseSkipPayload = (payload: unknown): { offerId: string } | null => {
  if (!isRecord(payload)) {
    return null
  }

  const { offerId } = payload

  if (typeof offerId !== "string") {
    return null
  }

  return { offerId }
}

export const buildClassAquariumAwards = (
  sessionState: ClassAquariumSession,
  players: readonly MinigamePlayer[],
): MinigameAward[] => {
  const awards: MinigameAward[] = []
  let maxDecor = 0

  for (const player of players) {
    const decor = sessionState.playersByClient[player.clientId]?.decorAdded ?? 0

    if (decor > maxDecor) {
      maxDecor = decor
    }
  }

  if (maxDecor > 0) {
    const winners = players
      .filter(
        (player) =>
          (sessionState.playersByClient[player.clientId]?.decorAdded ?? 0) ===
          maxDecor,
      )
      .map((player) => ({
        playerId: player.id,
        clientId: player.clientId,
        username: player.username,
        avatar: player.avatar,
        accessory: player.accessory,
        valueLabel: `${maxDecor} reef ${maxDecor === 1 ? "piece" : "pieces"}`,
      }))

    if (winners.length > 0) {
      awards.push({
        id: "reef-architect",
        title: "Reef Architect",
        subtitle: "Most plants and reef decor placed",
        icon: AQUARIUM_BADGE_PATHS.reefArchitect,
        winners,
      })
    }
  }

  let maxCreatures = 0

  for (const player of players) {
    const stats = sessionState.playersByClient[player.clientId]
    const total = (stats?.crittersAdded ?? 0) + (stats?.bigAdded ?? 0)

    if (total > maxCreatures) {
      maxCreatures = total
    }
  }

  if (maxCreatures > 0) {
    const winners = players
      .filter((player) => {
        const stats = sessionState.playersByClient[player.clientId]

        return (stats?.crittersAdded ?? 0) + (stats?.bigAdded ?? 0) === maxCreatures
      })
      .map((player) => ({
        playerId: player.id,
        clientId: player.clientId,
        username: player.username,
        avatar: player.avatar,
        accessory: player.accessory,
        valueLabel: `${maxCreatures} ${maxCreatures === 1 ? "creature" : "creatures"}`,
      }))

    if (winners.length > 0) {
      awards.push({
        id: "marine-biologist",
        title: "Marine Biologist",
        subtitle: "Most fish and ocean creatures added",
        icon: AQUARIUM_BADGE_PATHS.marineBiologist,
        winners,
      })
    }
  }

  if (sessionState.waterLevel >= 1) {
    const participants = players
      .filter((player) => {
        const stats = sessionState.playersByClient[player.clientId]

        if (stats === undefined) {
          return false
        }

        return (
          stats.correctCount > 0 ||
          stats.decorAdded + stats.crittersAdded + stats.bigAdded > 0
        )
      })
      .map((player) => ({
        playerId: player.id,
        clientId: player.clientId,
        username: player.username,
        avatar: player.avatar,
        accessory: player.accessory,
        valueLabel: "100% Full Tank",
      }))

    if (participants.length > 0) {
      awards.push({
        id: "ocean-guardian",
        title: "Ocean Guardian",
        subtitle: "Helped fill the shared class aquarium to 100%",
        icon: AQUARIUM_BADGE_PATHS.oceanGuardian,
        winners: participants,
      })
    }
  }

  return awards
}

const handlePickAction = (
  ctx: MinigameServerContext<ClassAquariumSession>,
  player: MinigamePlayer,
  payload: unknown,
): void => {
  const parsed = parsePickPayload(payload)

  if (parsed === null) {
    return
  }

  const progress = ctx.sessionState.playersByClient[player.clientId]
  const head = progress?.pendingOffers.at(0)

  if (progress === undefined || head === undefined) {
    return
  }

  if (head.offerId !== parsed.offerId || !head.choices.includes(parsed.itemId)) {
    return
  }

  const catalogItem = getAquariumItem(parsed.itemId)

  if (catalogItem === undefined) {
    return
  }

  progress.pendingOffers.shift()

  const placement = computeSpawnPlacement(
    catalogItem,
    ctx.sessionState.waterLevel,
    ctx.sessionState.items,
  )
  const contributor = toContributor(player)
  const newItem: AquariumTankItem = {
    id: `item-${ctx.sessionState.nextItemSeq}`,
    itemId: catalogItem.id,
    category: catalogItem.category,
    x: placement.x,
    y: placement.y,
    z: placement.z,
    scale: placement.scale,
    phase: placement.phase,
    addedAt: Date.now(),
    addedBy: contributor,
  }

  ctx.sessionState.nextItemSeq += 1
  ctx.sessionState.items.push(newItem)

  if (catalogItem.category === "decor") {
    progress.decorAdded += 1
  } else if (catalogItem.category === "small") {
    progress.crittersAdded += 1
  } else {
    progress.bigAdded += 1
  }

  runCrowdingControl(ctx)

  ctx.emitToHost("item-added", {
    item: newItem,
    addedBy: contributor,
  })
  ctx.emitToHost("state", buildAquariumSnapshot(ctx.sessionState))
  emitHeadOffer(ctx, player, false)
}

const handleSkipAction = (
  ctx: MinigameServerContext<ClassAquariumSession>,
  player: MinigamePlayer,
  payload: unknown,
): void => {
  const parsed = parseSkipPayload(payload)

  if (parsed === null) {
    return
  }

  const progress = ctx.sessionState.playersByClient[player.clientId]
  const head = progress?.pendingOffers.at(0)

  if (progress === undefined || head === undefined) {
    return
  }

  if (head.offerId !== parsed.offerId) {
    return
  }

  progress.pendingOffers.shift()
  emitHeadOffer(ctx, player, false)
}

export const classAquariumServerPlugin: MinigameServerPlugin<ClassAquariumSession> =
  {
    manifest: classAquariumManifest,
    createSessionState: createEmptySession,
    // Required by interface even for Practice-only widgets.
    onRoundStart: (ctx) => {
      ctx.emitToHost("state", buildAquariumSnapshot(ctx.sessionState))
    },
    onPracticeStart: (ctx) => {
      resetSessionInPlace(ctx.sessionState)
      ctx.emitToHost("state", buildAquariumSnapshot(ctx.sessionState))
    },
    onPracticeAnswer: (ctx, event) => {
      if (!event.correct) {
        return
      }

      const { sessionState } = ctx
      const connectedCount = ctx.players.filter(
        (player) => player.connected,
      ).length
      const activePlayers = Math.max(
        1,
        connectedCount > 0 ? connectedCount : ctx.players.length,
      )
      const totalQuestions = Math.max(
        1,
        event.totalQuestions ?? DEFAULT_TOTAL_QUESTIONS,
      )
      const paceMultiplier = resolvePaceMultiplier(ctx.settings)
      const delta = computeWaterDelta(
        activePlayers,
        totalQuestions,
        paceMultiplier,
      )
      const prevWater = sessionState.waterLevel

      if (sessionState.waterLevel < 1) {
        sessionState.waterLevel = Math.min(1, sessionState.waterLevel + delta)

        if (
          prevWater < 1 &&
          sessionState.waterLevel >= 1 &&
          !sessionState.reefFullEmitted
        ) {
          sessionState.reefFullEmitted = true
          ctx.emitToHost("reef-full", {
            waterLevel: sessionState.waterLevel,
            addedBy: toContributor(event.player),
          })
        }
      } else {
        sessionState.reefOvercharge = Math.min(
          1,
          sessionState.reefOvercharge + delta * OVERCHARGE_MULTIPLIER,
        )
      }

      const progress = ensurePlayerProgress(
        sessionState,
        event.player.clientId,
      )

      progress.correctCount += 1

      ctx.emitToHost("water-add", {
        delta,
        waterLevel: sessionState.waterLevel,
        reefOvercharge: sessionState.reefOvercharge,
        addedBy: toContributor(event.player),
      })
      ctx.emitToHost("state", buildAquariumSnapshot(sessionState))

      const hadPending = progress.pendingOffers.length > 0
      const pickEvery = resolvePickEvery(ctx.settings)

      if (event.roundCompleted === true) {
        // Round completion prioritizes the Big Centerpiece offer so students never face back-to-back modals.
        progress.correctSinceSmallPick = 0
        progress.roundsCompleted += 1
        enqueueOffer(sessionState, progress, "big")
      } else {
        progress.correctSinceSmallPick += 1

        if (progress.correctSinceSmallPick >= pickEvery) {
          progress.correctSinceSmallPick = 0

          const tier: AquariumOfferTier =
            sessionState.waterLevel < DECOR_ONLY_WATER_THRESHOLD
              ? "decor"
              : "small"

          enqueueOffer(sessionState, progress, tier)
        }
      }

      if (!hadPending && progress.pendingOffers.length > 0) {
        emitHeadOffer(ctx, event.player, false)
      }
    },
    onPlayerAction: (ctx, player, action) => {
      if (action.type === "pick") {
        handlePickAction(ctx, player, action.payload)

        return
      }

      if (action.type === "skip") {
        handleSkipAction(ctx, player, action.payload)
      }
    },
    onPlayerReconnect: (ctx, player) => {
      emitHeadOffer(ctx, player, true)
    },
    onHostReconnect: (ctx) => {
      ctx.emitToHost("state", buildAquariumSnapshot(ctx.sessionState))
    },
    getSessionAwards: (sessionState, players) =>
      buildClassAquariumAwards(sessionState, players),
  }
