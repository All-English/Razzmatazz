# Razzmatazz Mini-Game SDK Guide

A practical, AI-prompt-ready guide for building classroom mini-games inside Razzmatazz (`@razzia/minigames`).

You do not need a new server, a new WebSocket library, or a new Docker container to add a game. Every mini-game lives in one small folder, registers in two lines, rides Razzmatazz's existing Socket.IO connection, and ships inside the single production Docker build.

---

## 1. Quick Overview

How a Razzmatazz mini-game works:

- **One shared Socket.IO pipe**: The server runs your game inside the Node backend (`@razzia/socket`) and routes your custom events over `minigame:event`, `minigame:playerAction`, and `minigame:hostAction`. You never touch socket rooms, PIN codes, or reconnection plumbing.
- **Equal-footing rule (critical)**: Quiz points, accuracy, and speed **never** grant extra ammo, damage, speed boosts, head starts, or extra blocks/pieces inside a mini-game. In **Persistent Builder / Puzzle** games, completing the quiz phase unlocks the round and **every student receives the exact same fixed allotment per round** (e.g., 5 blocks or 3 puzzle pieces). Quiz stats are tracked separately and celebrated alongside mini-game awards in the end-of-session Award Ceremony.
- **Three mini-game archetypes** (built on the two `manifest.kind` values):
  - **Escalating Campaign** (`kind: "persistent"`, **~45s per visit** — Robot Run style): 1 full escalating round or 2 quick ~20–22s heats per quiz cycle, scaling smoothly across **up to 6 rounds** via `ctx.roundNumber` (e.g., R1 Warmup → R6 Finale) so 3m/5m/7m/10m soft timers all build steadily. For **Round 7+**, hold at **Tier 6 max difficulty** while varying the map, arena layout, hazard pattern, or obstacle rotation (tracking recent picks in `sessionState` to avoid back-to-back repeats) so long/unlimited games stay fair and fresh. Cumulative stats, scores, and history stay in `sessionState`. Live classroom sessions **skip `MINIGAME_SUMMARY`** between rounds — show a brief 2–3s in-canvas wrap beat before calling `ctx.endRound({ awards: [], playerStats })`, and return all winners & badges **once** at session end via `getSessionAwards(sessionState, players)`. Excluded from **Party Mix (Random)** by default.
  - **Persistent Builder** (`kind: "persistent"`, **15–30s per visit**, up to ~45s safety timer — Tallest Tower / Chill Art style): completing each quiz cycle unlocks the next build round where **every student receives the exact same fixed allotment** (e.g., 5 blocks or 3 puzzle pieces) to add onto their persistent tower or shared class mural stored in `sessionState`. Live sessions use the same flow: skip `MINIGAME_SUMMARY` between rounds (hold a 2–3s in-canvas wrap beat) and return all final winners & badges **once** via `getSessionAwards(sessionState, players)`. Excluded from **Party Mix (Random)** by default.
  - **Quick Arcade** (`kind: "intermission"`, **45–60s per visit** — Party Mix style): fresh standalone state every round (`partyMixEligible: true` by default). Live sessions show the quick round-winner `MINIGAME_SUMMARY` screen right after each round, and awards also feed into the final Award Ceremony.
  - Override Party Mix defaults with `partyMixEligible?: boolean`; Party Mix also automatically respects `minPlayers`.
- **Two classroom modes** (Race mode is a standalone speed-quiz mode without mini-games):
  - **Versus triggers** (`supportsVersus: true`): Launched every N questions or whenever the class unlocks a **Class Sprint** goal.
  - **Practice widget** (`supportsPractice: true`): Runs silently alongside untimed Practice Mode and updates a shared projector widget (`PracticeHostView`) whenever students answer sentences.
- **Host-owned soft session timer**: The lobby already provides a projector-only soft time limit (`Unlimited`, `3m`, `5m`, `7m`, `10m`) for both Versus and Practice modes that finishes cleanly after the current round wraps up. Mini-games should **not** build their own overall session timer or hard-code a fixed total round count — only manage per-round duration (`ctx.setTimer(...)` → `ctx.endRound(...)`).
- **Single Docker deploy**: The `Dockerfile` already copies `packages/minigames/package.json` and runs `pnpm build`, bundling client views into `@razzia/web` (Vite) and server plugins into `@razzia/socket/dist/index.cjs` (esbuild).
- **Zero extra npm packages needed**: Pure TypeScript + React 19 + Tailwind CSS + HTML5 Canvas gives you almost any 2D arcade, party, vote, or co-op game without changing `pnpm-lock.yaml`.

> **Naming note**: The app is **Razzmatazz**; internal workspace imports use `@razzia/common/*` and `@razzia/minigames/*`.

---

## 2. Folder Layout & 2-Line Registration

### Step 1: Create your game folder

Pick a short kebab-case ID (for example `rocket-relay`, `mystery-box`, or `boss-battle`) and create three files:

```text
packages/minigames/src/games/<your-game-id>/
├── manifest.ts   # Metadata (id, name, icon, kind, mode flags, devOnly)
├── server.ts     # Pure Node/TypeScript game logic (NO React, NO .tsx!)
└── client.tsx    # React views: HostView, PlayerView, optional PracticeHostView
```

Reference implementation to copy from:
[`packages/minigames/src/games/_template/`](packages/minigames/src/games/_template/manifest.ts) (`manifest.ts`, `server.ts`, `client.tsx`).

### Step 2: Register the server plugin (2 lines)

Edit [`packages/minigames/src/server-registry.ts`](packages/minigames/src/server-registry.ts) — mirror how `_template` is wired:

```ts
import type { MinigameManifest } from "@razzia/common/types/game"
import { templateServerPlugin } from "./games/_template/server"
// 1. Add your import:
import { rocketRelayServerPlugin } from "./games/rocket-relay/server"
import type { MinigameServerContext, MinigameServerPlugin } from "./sdk/types"

// ...existing eraseServerPlugin helper...

const SERVER_PLUGINS: Array<MinigameServerPlugin<unknown>> = [
  eraseServerPlugin(templateServerPlugin),
  // 2. Register with eraseServerPlugin(...):
  eraseServerPlugin(rocketRelayServerPlugin),
]
```

### Step 3: Register the client plugin (2 lines)

Edit [`packages/minigames/src/client-registry.ts`](packages/minigames/src/client-registry.ts) — mirror how `_template` is wired:

```ts
import type { MinigameManifest } from "@razzia/common/types/game"
import { templateClientPlugin } from "./games/_template/client"
// 1. Add your import:
import { rocketRelayClientPlugin } from "./games/rocket-relay/client"
import type { MinigameClientPlugin } from "./sdk/client-types"

const CLIENT_PLUGINS: MinigameClientPlugin[] = [
  templateClientPlugin,
  // 2. Add to the array:
  rocketRelayClientPlugin,
]
```

That's it! Keep `manifest.id` identical across `manifest.ts`, `server.ts`, and `client.tsx` (both registries key their `Map` by `plugin.manifest.id`).

---

## 3. Complete SDK Reference

### Imports

| Where | Import from |
| --- | --- |
| `manifest.ts` | `import type { MinigameManifest } from "@razzia/common/types/game"` |
| `server.ts` | `import type { ... } from "../../sdk"` (and `assignTeams` value import from `"../../sdk"` if calling standalone) |
| `client.tsx` | `import { ... } from "../../sdk/client-types"` (types, `drawAvatar`, `useVirtualThumbstick`, `useThrottledFrame`) |

Registry exports (used by the host app and sandbox):

- `@razzia/minigames/server-registry`: `getServerMinigame(id)`, `listMinigameManifests(includeDevOnly = false)`, `getVersusMinigameIds(includeDevOnly = false)`
- `@razzia/minigames/client-registry`: `getClientMinigame(id)`, `listClientMinigameManifests(includeDevOnly = false)`

---

### `MinigameManifest`

Defined in `packages/common/src/types/game/index.ts`.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Unique ID matching your folder name (e.g. `"tap-relay"`). |
| `name` | `string` | Yes | Display name shown in the lobby, intro banner, and sandbox. |
| `description` | `string` | Yes | One-sentence description shown to teachers and students. |
| `icon` | `string` | Yes | Plain-text badge string; keep `""` rather than using emojis or image paths (native `<select>` `<option>` tags render it as text). Use `/images/<game-id>/<badge>.png` on `award.icon` instead. |
| `kind` | `"intermission" \| "persistent"` | Yes | `"intermission"` for Quick Arcade standalone rounds (shows `MINIGAME_SUMMARY` after each round); `"persistent"` for Escalating Campaign or Persistent Builder games where `sessionState` carries across rounds (live sessions skip `MINIGAME_SUMMARY` between rounds and show badges/winners once at the final Award Ceremony). |
| `supportsVersus` | `boolean` | Yes | If `true`, available in Versus mode (joins Party Mix according to `partyMixEligible` / `kind` when not `devOnly`). |
| `supportsPractice` | `boolean` | Yes | If `true`, selectable as a Practice Mode live projector widget. |
| `minPlayers` | `number` | No | Optional minimum player hint. Keep `1` so Sandbox solo testing works smoothly; Party Mix skips games when fewer players are connected. |
| `defaultDurationSec` | `number` | No | Optional default round duration hint in seconds. |
| `partyMixEligible` | `boolean` | No | Optional override for **Party Mix (Random)**. Defaults to `true` for `"intermission"` and `false` for `"persistent"`. |
| `settings` | `readonly MinigameSettingDefinition[]` | No | Optional per-game lobby controls (`select`, `boolean`, or `number`). Shown automatically when the game is selected directly; Party Mix uses each field's `defaultValue`. |
| `tutorial` | `readonly MinigameTutorialStep[]` | No | Optional Kahoot-style projector tutorial (`Array<{ text: string; image: string }>`, max 4 slides). Shown once per session before Round 1 with Previous / Next / Start Game / Skip tutorial controls. |
| `devOnly` | `boolean` | No | When `true`, hidden from live classroom lobbies and only visible in `/manager/sandbox`. |

---

### `MinigamePlayer`

Passed into server hooks, `ctx.players`, and client view props.

```ts
export interface MinigamePlayer {
  id: string        // Current socket/session player ID (may change on reconnect)
  clientId: string  // Stable identity across refreshes/reconnects — key scores by THIS!
  username: string
  connected: boolean
  avatar?: string
  teamId?: string
}
```

> **Tip**: Always key persistent scores, votes, and team memberships by `player.clientId`, not `player.id`. Use `player.id` when calling `ctx.emitToPlayer(player.id, ...)`.

---

### `MinigameServerPlugin<TSession>`

Defined in `packages/minigames/src/sdk/types.ts`.

| Hook / Property | Signature | Required | When it runs |
| --- | --- | --- | --- |
| `manifest` | `MinigameManifest` | Yes | Metadata used by registries, lobby pickers, and intro UI. |
| `createSessionState` | `() => TSession` | Yes | Once per game session (or sandbox reset). |
| `onRoundStart` | `(ctx: MinigameServerContext<TSession>) => void` | Yes | Every time a round begins (Versus trigger or Sandbox Start Round). |
| `onRoundEnd` | `(ctx: MinigameServerContext<TSession>) => void` | No | Cleanup / post-round bookkeeping after a round finishes. |
| `onPlayerAction` | `(ctx, player: MinigamePlayer, action: MinigameAction) => void` | No | Student sends `sendAction(type, payload?)`. `action` is `{ type: string; payload?: unknown }`. |
| `onHostAction` | `(ctx, action: MinigameAction) => void` | No | Host projector sends `sendAction(type, payload?)` (e.g. `"start-wave"`, `"reveal"`). |
| `onPlayerJoin` | `(ctx, player: MinigamePlayer) => void` | No | A new player joins mid-session. |
| `onPlayerLeave` | `(ctx, player: MinigamePlayer) => void` | No | A player disconnects or leaves. |
| `onPlayerReconnect` | `(ctx, player: MinigamePlayer) => void` | No | A player refreshes or reconnects mid-round — re-send snapshot + timer to `player.id`. |
| `onHostReconnect` | `(ctx) => void` | No | The host projector refreshes mid-round — re-send snapshot + timer via `ctx.emitToHost(...)`. |
| `onPracticeStart` | `(ctx) => void` | No | Practice Mode begins with this game selected as the widget. |
| `onPracticeAnswer` | `(ctx, event: PracticeAnswerEvent) => void` | No | A student submits an answer in Practice Mode. |
| `getSessionAwards` | `(sessionState: TSession, players: MinigamePlayer[]) => MinigameAward[]` | No | Called when building session-end Award Ceremony awards. |

> **Note**: There is no `onSessionEnd` hook. Use `onRoundEnd` for per-round teardown and `getSessionAwards(sessionState, players)` to return final multi-winner awards for the Award Ceremony. For `kind: "persistent"` games, live classroom sessions automatically skip `STATUS.MINIGAME_SUMMARY` (advancing directly to the next question/sprint mid-session, or directly to the final Award Ceremony when the session ends; `/manager/sandbox` still displays round summaries for developer testing). Hold a brief 2–3s in-canvas wrap beat before calling `ctx.endRound({ awards: [], playerStats })`, and return all final winners & badges from `getSessionAwards(sessionState, players)`. Timers and loops created via `ctx` are cleaned up automatically when the round ends.

`PracticeAnswerEvent` shape:

```ts
export interface PracticeAnswerEvent {
  player: MinigamePlayer
  correct: boolean
  questionIndex: number
  timestamp: number
}
```

`MinigameAction` shape (grouped into one object to satisfy the repo's `max-params: 3` lint rule):

```ts
export interface MinigameAction {
  type: string
  payload?: unknown
}
```

---

### `MinigameServerContext<TSession>`

| Member | Signature / Type | Notes |
| --- | --- | --- |
| `roundNumber` | `readonly number` | 1-based round counter (`1`, `2`, `3`, ...). |
| `players` | `readonly MinigamePlayer[]` | Current players (including bots in Sandbox). |
| `settings` | `Readonly<MinigameSettingsValues>` | Sanitized per-game lobby settings (defaults applied when omitted or invalid). |
| `sessionState` | `TSession` | Mutable state created by `createSessionState()`. Persists across rounds in `"persistent"` games. |
| `emitToAll` | `(event: string, payload: unknown) => void` | Broadcasts a custom event to host + all players. |
| `emitToHost` | `(event: string, payload: unknown) => void` | Sends only to the projector / host view. |
| `emitToPlayer` | `(playerId: string, event: string, payload: unknown) => void` | Sends only to one player socket (`player.id`). |
| `startLoop` | `(hz: number, onTick: (dtSec: number) => void) => () => void` | Fixed-rate server loop. `dtSec` is elapsed **seconds** (e.g. `~0.05` at `20` Hz). Returns a stop function; also auto-stopped on round end. |
| `setTimer` | `(seconds: number, onComplete: () => void, onTick?: (remainingSec: number) => void) => () => void` | Countdown timer in seconds. Calls `onTick(remainingSec)` as it counts down and `onComplete()` at 0. Returns a cancel function; auto-cleaned up on round end. |
| `setTimeout` | `(ms: number, fn: () => void) => () => void` | One-shot delay in milliseconds. Returns a cancel function; auto-cleaned up on round end. |
| `assignTeams` | `(teamCount: number, names?: readonly string[]) => Record<string, MinigamePlayer[]>` | Deterministic balanced team assignment. Preserves existing valid `teamId` values across rounds and places unassigned/late-joining players on the smallest team. |
| `endRound` | `(result: MinigameRoundResult) => void` | Ends the active round and stops timers/loops. For `kind: "intermission"`, broadcasts `MINIGAME_SUMMARY`; for `kind: "persistent"`, live sessions skip `MINIGAME_SUMMARY` and advance directly to the next question/sprint or final Award Ceremony (Sandbox still previews round summaries). |

> **Standalone helper**: `assignTeams(players, teamCount, names?)` is also exported from `@razzia/minigames/sdk` for pure unit tests.

> **Per-game lobby settings example** (inside `manifest.ts`):
> ```ts
> settings: [
>   {
>     id: "difficulty",
>     label: "Difficulty",
>     type: "select",
>     options: [
>       { value: "easy", label: "Easy" },
>       { value: "hard", label: "Hard" },
>     ],
>     defaultValue: "easy",
>   },
>   { id: "gems", label: "Bonus Gems", type: "boolean", defaultValue: true },
>   { id: "heats", label: "Heats", type: "number", min: 1, max: 3, step: 1, defaultValue: 2 },
> ]
> ```
> Read sanitized values inside server hooks via `ctx.settings.difficulty`, `ctx.settings.gems`, and `ctx.settings.heats`.

---

### `MinigameClientPlugin` & View Props

Defined in `packages/minigames/src/sdk/client-types.ts`.

```ts
export type MinigameEventHandler = (payload: unknown) => void

export interface MinigameBaseViewProps {
  players: MinigamePlayer[]
  roundNumber: number
  timeLeft: number | null
  sendAction: (type: string, payload?: unknown) => void
  onEvent: (event: string, handler: MinigameEventHandler) => () => void
}

export type MinigameHostViewProps = MinigameBaseViewProps

export interface MinigamePlayerViewProps extends MinigameBaseViewProps {
  me: MinigamePlayer
}

export type MinigamePracticeHostViewProps = MinigameBaseViewProps

export interface MinigameClientPlugin {
  manifest: MinigameManifest
  HostView: ComponentType<MinigameHostViewProps>
  PlayerView: ComponentType<MinigamePlayerViewProps>
  PracticeHostView?: ComponentType<MinigamePracticeHostViewProps>
}
```

- Always return the unsubscribe functions returned by `onEvent(...)` from your `useEffect` cleanup.
- For 20 Hz real-time games, import `useThrottledFrame` from `../../sdk/client-types` to update Canvas refs on every packet (`onFrame`) while throttling React HUD state (`setFrame`) to ~250 ms (`4 Hz`) or phase transitions (see Section 5, Rule 11).
- `HostView` is designed for the classroom projector (wide layout, readable from the back row). `MinigameHost` wraps `HostView` in `min-h-0 w-full max-w-[1680px] flex-1` (`px-3 pt-0 pb-3 sm:px-5`), so arena/canvas `HostView`s should fill that full stage (`flex h-full min-h-0 w-full flex-1 flex-col`) without cramped `max-w-5xl` / `max-w-6xl` wrapper caps or vertical scrolling (keep inner max-widths only on pure text/card panels if stretching hurts readability).
- `PlayerView` is designed primarily for **tablets in landscape orientation** (wide 4:3 touch layout, minimal scrolling, scaling gracefully on phones). Follow the four rules in **Section 4.8**:
  - **Full-screen edge-to-edge:** Fill 100% of the viewport (`flex h-full min-h-0 w-full flex-1`) with an opaque background or canvas — never wrap `PlayerView` in a centered card (`mx-auto`, `max-w-*`, outer `rounded-*`, outer `border`, or outer margin) that lets the Razzmatazz background show through.
  - **Canonical touch-anywhere joystick:** Any game needing directional drag/steering **must** use the shared `useVirtualThumbstick` + `VirtualThumbstickOverlay` from `../../sdk/client-types` so every game looks and feels identical (translucent circular joystick with frosted white outer ring, 4 directional triangles, recessed dark socket, and purple knob; sits at bottom-center when idle, moves to where the player first touches while dragging with the same translucency, and returns to bottom-center on release).
  - **Tap-anywhere action surface:** Any single-action tap/click/hold game must bind input across the entire screen rather than drawing a dedicated single-purpose click button (only use buttons when they serve distinct purposes like multiple choices, lanes, or secondary actions).
  - **Full-map camera zoom (arena/map games):** When players run around a map, fit the entire map cleanly on screen whenever the viewport allows a readable scale (especially on landscape tablets); only zoom in and follow the player on smaller screens or intentionally huge worlds where fitting the whole map would make avatars too tiny to read.
- `PracticeHostView` is optional — omit it if `supportsPractice: false`, or provide it for live Practice Mode widgets.
- The host app wraps `HostView`, `PlayerView`, and `PracticeHostView` in a React `ErrorBoundary`, so a runtime crash in your plugin will not take down the quiz.

---

### Awards & Multi-Winner Stats

Defined in `packages/common/src/types/game/index.ts`.

```ts
export interface MinigameAwardWinner {
  playerId: string
  clientId: string
  username: string
  valueLabel: string // e.g. "42 taps", "9/10 hits", "Team Amber (120)"
}

export interface MinigameAward {
  id: string
  title: string          // e.g. "Top Tapper"
  subtitle?: string      // e.g. "Most taps across the session"
  icon: string           // e.g. "⚡"
  winners: MinigameAwardWinner[] // Array! Supports ties and whole winning teams
}

export interface MinigameLeaderboardEntry {
  playerId: string
  clientId?: string
  username: string
  score: number
  scoreLabel?: string
  rank: number
  teamId?: string
}

export interface MinigameRoundResult {
  summaryTitle?: string
  leaderboard?: MinigameLeaderboardEntry[]
  awards: MinigameAward[]
  playerStats?: Record<string, Record<string, string | number>> // keyed by clientId
}
```

At the end of a quiz session, Razzmatazz combines quiz-side stats (`QuizPlayerStat`) with mini-game awards into `SessionAward[]`:

```ts
export interface QuizPlayerStat {
  clientId: string
  username: string
  correctCount: number
  wrongCount: number
  points: number
}

export interface SessionAward {
  id: string
  source: "quiz" | "minigame"
  gameName?: string
  title: string
  subtitle?: string
  icon: string
  winners: MinigameAwardWinner[]
}
```

Award design tips:
- Return **multiple** awards! Reward variety (e.g. Highest Score, Most Consistent, Biggest Comeback, Winning Team, All-Class Victory).
- `winners` is always an array, so ties and full teams are first-class citizens — no ugly tie-breakers required.
- Put extra per-player numbers (keyed by `clientId`) in `playerStats` for summary displays and debugging.

---

### Protocol Events & Statuses (for debugging in Sandbox)

- `EVENTS.MINIGAME`: `minigame:list`, `minigame:data`, `minigame:event`, `minigame:playerAction`, `minigame:hostAction`, `minigame:skip`, `minigame:continue`, `minigame:launchNow`
- `EVENTS.SPRINT`: `sprint:progress`, `sprint:submit`, `sprint:skipToMinigame`
- `EVENTS.SANDBOX`: `sandbox:create`, `sandbox:destroy`, `sandbox:addBot`, `sandbox:removeBot`, `sandbox:botAction`, `sandbox:startRound`, `sandbox:resetSession`, `sandbox:simulatePracticeAnswer`, `sandbox:previewAwards`, `sandbox:created`, `sandbox:state`
- New `STATUS` values: `SPRINT_PROGRESS`, `MINIGAME_INTRO`, `MINIGAME_ACTIVE`, `MINIGAME_SUMMARY`

---

## 4. Copy-Paste Starter Snippets

All four starters below follow the repo's strict TypeScript settings (`verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, `noUnusedParameters`) and `.oxlintrc.json` rules (`max-params: 3`, no semicolons, double quotes, no `any`, no `!`, no `++`, capitalized comments above lines).

### Starter A: Choice / Turn / Tap Game (`intermission`, Party Mix eligible)

A 15-second **Lucky Chest** pick-one intermission where every student taps A, B, or C. Fresh state every round.

`packages/minigames/src/games/lucky-chest/manifest.ts`:

```ts
import type { MinigameManifest } from "@razzia/common/types/game"

export const luckyChestManifest: MinigameManifest = {
  id: "lucky-chest",
  name: "Lucky Chest",
  description: "Pick one of three mystery chests before time runs out!",
  icon: "🎁",
  kind: "intermission",
  supportsVersus: true,
  supportsPractice: false,
  minPlayers: 1,
  defaultDurationSec: 12,
  devOnly: true,
}
```

`packages/minigames/src/games/lucky-chest/server.ts`:

```ts
import type {
  MinigameAward,
  MinigameLeaderboardEntry,
  MinigameServerContext,
  MinigameServerPlugin,
} from "../../sdk"
import { luckyChestManifest } from "./manifest"

const ROUND_DURATION_SEC = 12
const CHEST_COUNT = 3

interface LuckyChestSession {
  picksByClient: Record<string, number>
  rewards: number[]
  lastTimeLeft: number
}

const getChestIndex = (payload: unknown): number | null => {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("chest" in payload) ||
    typeof payload.chest !== "number"
  ) {
    return null
  }

  const index = Math.floor(payload.chest)

  if (index < 0 || index >= CHEST_COUNT) {
    return null
  }

  return index
}

const rollRewards = (): number[] => {
  const pool = [10, 25, 50]

  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = pool[i]

    pool[i] = pool[j]
    pool[j] = temp
  }

  return pool
}

const buildSnapshot = (ctx: MinigameServerContext<LuckyChestSession>) => ({
  timeLeft: ctx.sessionState.lastTimeLeft,
  pickCount: Object.keys(ctx.sessionState.picksByClient).length,
  picksByClient: { ...ctx.sessionState.picksByClient },
})

const finishRound = (ctx: MinigameServerContext<LuckyChestSession>): void => {
  const { players, sessionState } = ctx
  const scored = players.map((player) => {
    const pick = sessionState.picksByClient[player.clientId]
    const score = pick === undefined ? 0 : (sessionState.rewards[pick] ?? 0)

    return { player, score, pick }
  })

  scored.sort((left, right) => right.score - left.score)

  const leaderboard: MinigameLeaderboardEntry[] = scored.map((entry, idx) => ({
    playerId: entry.player.id,
    clientId: entry.player.clientId,
    username: entry.player.username,
    score: entry.score,
    scoreLabel: `${entry.score} coins`,
    rank: idx + 1,
  }))

  const topScore = scored[0]?.score ?? 0
  const awards: MinigameAward[] = []

  if (topScore > 0) {
    awards.push({
      id: "lucky-winner",
      title: "Treasure Hunter",
      subtitle: "Picked the richest chest",
      icon: "💎",
      winners: scored
        .filter((entry) => entry.score === topScore)
        .map((entry) => ({
          playerId: entry.player.id,
          clientId: entry.player.clientId,
          username: entry.player.username,
          valueLabel: `${topScore} coins`,
        })),
    })
  }

  ctx.endRound({
    summaryTitle: "Lucky Chest Reveal",
    leaderboard,
    awards,
  })
}

export const luckyChestServerPlugin: MinigameServerPlugin<LuckyChestSession> = {
  manifest: luckyChestManifest,
  createSessionState: () => ({
    picksByClient: {},
    rewards: rollRewards(),
    lastTimeLeft: ROUND_DURATION_SEC,
  }),
  onRoundStart: (ctx) => {
    ctx.sessionState.picksByClient = {}
    ctx.sessionState.rewards = rollRewards()
    ctx.sessionState.lastTimeLeft = ROUND_DURATION_SEC
    ctx.emitToAll("state", buildSnapshot(ctx))

    ctx.setTimer(
      ROUND_DURATION_SEC,
      () => finishRound(ctx),
      (remainingSec) => {
        ctx.sessionState.lastTimeLeft = remainingSec
        ctx.emitToAll("timer", { timeLeft: remainingSec })
      },
    )
  },
  onPlayerAction: (ctx, player, action) => {
    if (action.type !== "pick") {
      return
    }

    // Lock in each player's first valid choice for the round.
    if (Object.hasOwn(ctx.sessionState.picksByClient, player.clientId)) {
      return
    }

    const chest = getChestIndex(action.payload)

    if (chest === null) {
      return
    }

    ctx.sessionState.picksByClient[player.clientId] = chest
    ctx.emitToAll("state", buildSnapshot(ctx))

    // End early if every connected player has picked.
    const everyonePicked =
      ctx.players.length > 0 &&
      ctx.players.every((p) =>
        Object.hasOwn(ctx.sessionState.picksByClient, p.clientId),
      )

    if (everyonePicked) {
      finishRound(ctx)
    }
  },
  onPlayerReconnect: (ctx, player) => {
    ctx.emitToPlayer(player.id, "state", buildSnapshot(ctx))
  },
  onHostReconnect: (ctx) => {
    ctx.emitToHost("state", buildSnapshot(ctx))
  },
}
```

`packages/minigames/src/games/lucky-chest/client.tsx`:

```tsx
import { useEffect, useState } from "react"
import type {
  MinigameClientPlugin,
  MinigameHostViewProps,
  MinigamePlayerViewProps,
} from "../../sdk/client-types"
import { luckyChestManifest } from "./manifest"

interface ChestSnapshot {
  timeLeft: number
  pickCount: number
  picksByClient: Record<string, number>
}

const CHEST_LABELS = ["Chest A", "Chest B", "Chest C"] as const

const isChestSnapshot = (payload: unknown): payload is ChestSnapshot =>
  typeof payload === "object" &&
  payload !== null &&
  "picksByClient" in payload &&
  "pickCount" in payload

const useChestSnapshot = (
  onEvent: MinigameHostViewProps["onEvent"],
): ChestSnapshot | null => {
  const [snapshot, setSnapshot] = useState<ChestSnapshot | null>(null)

  useEffect(
    () =>
      onEvent("state", (payload) => {
        if (isChestSnapshot(payload)) {
          setSnapshot(payload)
        }
      }),
    [onEvent],
  )

  return snapshot
}

const HostView = ({
  players,
  timeLeft,
  onEvent,
}: MinigameHostViewProps) => {
  const snapshot = useChestSnapshot(onEvent)
  const picks = snapshot?.picksByClient ?? {}

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-2xl bg-slate-900 p-6 text-white">
      <div className="flex items-center justify-between">
        <h2 className="text-3xl font-bold">
          {luckyChestManifest.icon} {luckyChestManifest.name}
        </h2>
        <span className="text-2xl font-bold tabular-nums">
          {Math.ceil(timeLeft ?? snapshot?.timeLeft ?? 0)}s
        </span>
      </div>
      <p className="text-white/70">
        {snapshot?.pickCount ?? 0} / {players.length} players picked
      </p>
      <div className="grid grid-cols-3 gap-4">
        {CHEST_LABELS.map((label, idx) => {
          const count = Object.values(picks).filter((p) => p === idx).length

          return (
            <div
              key={label}
              className="rounded-xl bg-white/10 p-6 text-center"
            >
              <div className="text-5xl">🎁</div>
              <p className="mt-2 font-bold">{label}</p>
              <p className="text-sm text-amber-300">{count} picked</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const PlayerView = ({
  me,
  timeLeft,
  sendAction,
  onEvent,
}: MinigamePlayerViewProps) => {
  const snapshot = useChestSnapshot(onEvent)
  const myPick = snapshot?.picksByClient[me.clientId]

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col justify-between bg-slate-900 p-6 text-center text-white select-none">
      <div className="flex items-center justify-between text-sm text-white/70">
        <span>{me.username}</span>
        <span className="tabular-nums">
          {Math.ceil(timeLeft ?? snapshot?.timeLeft ?? 0)}s
        </span>
      </div>
      <div className="mx-auto grid w-full max-w-2xl grid-cols-3 gap-4">
        {CHEST_LABELS.map((label, idx) => {
          const selected = myPick === idx

          return (
            <button
              key={label}
              type="button"
              disabled={myPick !== undefined}
              onClick={() => sendAction("pick", { chest: idx })}
              className={`rounded-xl px-4 py-8 text-lg font-bold transition ${
                selected
                  ? "bg-amber-400 text-slate-950"
                  : "bg-white/10 hover:bg-white/20 disabled:opacity-40"
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>
      <p className="text-sm font-semibold text-white/60">
        {myPick === undefined ? "Choose one chest" : "Choice locked in"}
      </p>
    </div>
  )
}

export const luckyChestClientPlugin: MinigameClientPlugin = {
  manifest: luckyChestManifest,
  HostView,
  PlayerView,
}
```

---

### Starter B: Real-Time Arcade / HTML5 Canvas Game (`20 Hz` server loop)

Server runs authoritative physics at `20 Hz` using `ctx.startLoop(20, (dtSec) => ...)` and broadcasts lightweight positions. The projector renders smoothly with `<canvas>` + `requestAnimationFrame`.

`packages/minigames/src/games/comet-dodge/manifest.ts`:

```ts
import type { MinigameManifest } from "@razzia/common/types/game"

export const cometDodgeManifest: MinigameManifest = {
  id: "comet-dodge",
  name: "Comet Catch",
  description: "Move left and right to catch falling stars!",
  icon: "☄️",
  kind: "intermission",
  supportsVersus: true,
  supportsPractice: false,
  minPlayers: 1,
  defaultDurationSec: 20,
  devOnly: true,
}
```

`packages/minigames/src/games/comet-dodge/server.ts`:

```ts
import type {
  MinigameLeaderboardEntry,
  MinigameServerContext,
  MinigameServerPlugin,
} from "../../sdk"
import { cometDodgeManifest } from "./manifest"

const ROUND_DURATION_SEC = 20
const SERVER_HZ = 20
const PLAYER_SPEED = 0.75

interface AvatarState {
  x: number
  dir: -1 | 0 | 1
  score: number
}

interface StarState {
  id: number
  x: number
  y: number
  speed: number
}

interface CometSession {
  avatars: Record<string, AvatarState>
  stars: StarState[]
  nextStarId: number
  spawnCooldown: number
}

const getDirection = (payload: unknown): -1 | 0 | 1 => {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("dir" in payload)
  ) {
    return 0
  }

  if (payload.dir === -1 || payload.dir === 1) {
    return payload.dir
  }

  return 0
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

const stepWorld = (
  ctx: MinigameServerContext<CometSession>,
  rawDtSec: number,
): void => {
  // Clamp dtSec so a brief CPU hiccup never teleports stars past players.
  const dtSec = clamp(rawDtSec, 0, 0.1)
  const { sessionState } = ctx

  sessionState.spawnCooldown -= dtSec

  if (sessionState.spawnCooldown <= 0) {
    sessionState.spawnCooldown = 0.65
    sessionState.stars.push({
      id: sessionState.nextStarId,
      x: 0.08 + Math.random() * 0.84,
      y: 0,
      speed: 0.35 + Math.random() * 0.2,
    })
    sessionState.nextStarId += 1
  }

  for (const avatar of Object.values(sessionState.avatars)) {
    avatar.x = clamp(avatar.x + avatar.dir * PLAYER_SPEED * dtSec, 0.05, 0.95)
  }

  const remaining: StarState[] = []

  for (const star of sessionState.stars) {
    star.y += star.speed * dtSec
    let caught = false

    for (const avatar of Object.values(sessionState.avatars)) {
      if (star.y >= 0.84 && star.y <= 0.94 && Math.abs(star.x - avatar.x) < 0.07) {
        avatar.score += 1
        caught = true
        break
      }
    }

    if (!caught && star.y <= 1.05) {
      remaining.push(star)
    }
  }

  sessionState.stars = remaining
}

const finishRound = (ctx: MinigameServerContext<CometSession>): void => {
  const ranked = ctx.players
    .map((player) => ({
      player,
      score: ctx.sessionState.avatars[player.clientId]?.score ?? 0,
    }))
    .sort((left, right) => right.score - left.score)

  const leaderboard: MinigameLeaderboardEntry[] = ranked.map((entry, idx) => ({
    playerId: entry.player.id,
    clientId: entry.player.clientId,
    username: entry.player.username,
    score: entry.score,
    scoreLabel: `${entry.score} stars`,
    rank: idx + 1,
  }))

  const topScore = ranked[0]?.score ?? 0

  ctx.endRound({
    summaryTitle: "Comet Catch Results",
    leaderboard,
    awards:
      topScore > 0
        ? [
            {
              id: "star-catcher",
              title: "Star Catcher",
              icon: "🌟",
              winners: ranked
                .filter((entry) => entry.score === topScore)
                .map((entry) => ({
                  playerId: entry.player.id,
                  clientId: entry.player.clientId,
                  username: entry.player.username,
                  valueLabel: `${topScore} stars`,
                })),
            },
          ]
        : [],
  })
}

export const cometDodgeServerPlugin: MinigameServerPlugin<CometSession> = {
  manifest: cometDodgeManifest,
  createSessionState: () => ({
    avatars: {},
    stars: [],
    nextStarId: 1,
    spawnCooldown: 0.2,
  }),
  onRoundStart: (ctx) => {
    const avatars: Record<string, AvatarState> = {}

    for (const player of ctx.players) {
      avatars[player.clientId] = { x: 0.5, dir: 0, score: 0 }
    }

    ctx.sessionState.avatars = avatars
    ctx.sessionState.stars = []
    ctx.sessionState.spawnCooldown = 0.2

    // 20 Hz simulation loop (dtSec is elapsed seconds).
    ctx.startLoop(SERVER_HZ, (dtSec) => {
      stepWorld(ctx, dtSec)
      ctx.emitToAll("frame", {
        avatars: ctx.sessionState.avatars,
        stars: ctx.sessionState.stars,
      })
    })

    ctx.setTimer(
      ROUND_DURATION_SEC,
      () => finishRound(ctx),
      (remainingSec) => ctx.emitToAll("timer", { timeLeft: remainingSec }),
    )
  },
  onPlayerAction: (ctx, player, action) => {
    if (action.type !== "move") {
      return
    }

    const existing = ctx.sessionState.avatars[player.clientId]

    if (existing) {
      existing.dir = getDirection(action.payload)
    } else {
      ctx.sessionState.avatars[player.clientId] = {
        x: 0.5,
        dir: getDirection(action.payload),
        score: 0,
      }
    }
  },
  onPlayerReconnect: (ctx, player) => {
    ctx.emitToPlayer(player.id, "frame", {
      avatars: ctx.sessionState.avatars,
      stars: ctx.sessionState.stars,
    })
  },
  onHostReconnect: (ctx) => {
    ctx.emitToHost("frame", {
      avatars: ctx.sessionState.avatars,
      stars: ctx.sessionState.stars,
    })
  },
}
```

`packages/minigames/src/games/comet-dodge/client.tsx`:

```tsx
import { useEffect, useRef } from "react"
import {
  type MinigameClientPlugin,
  type MinigameHostViewProps,
  type MinigamePlayerViewProps,
  useVirtualThumbstick,
  VirtualThumbstickOverlay,
} from "../../sdk/client-types"
import { cometDodgeManifest } from "./manifest"

interface FramePayload {
  avatars: Record<string, { x: number; score: number }>
  stars: Array<{ id: number; x: number; y: number }>
}

const isFramePayload = (payload: unknown): payload is FramePayload =>
  typeof payload === "object" &&
  payload !== null &&
  "avatars" in payload &&
  "stars" in payload

const HostView = ({
  players,
  timeLeft,
  onEvent,
}: MinigameHostViewProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const latestRef = useRef<FramePayload>({ avatars: {}, stars: [] })
  const playersRef = useRef(players)

  useEffect(() => {
    playersRef.current = players
  }, [players])

  useEffect(() => {
    const offFrame = onEvent("frame", (payload) => {
      if (isFramePayload(payload)) {
        latestRef.current = payload
      }
    })

    let rafId = 0

    const draw = () => {
      const canvas = canvasRef.current
      const context = canvas?.getContext("2d")

      if (canvas && context) {
        const { width, height } = canvas

        context.fillStyle = "#0f172a"
        context.fillRect(0, 0, width, height)

        context.fillStyle = "#facc15"

        for (const star of latestRef.current.stars) {
          context.beginPath()
          context.arc(star.x * width, star.y * height, 10, 0, Math.PI * 2)
          context.fill()
        }

        context.textAlign = "center"
        context.font = "bold 14px sans-serif"

        for (const player of playersRef.current) {
          const avatar = latestRef.current.avatars[player.clientId]

          if (!avatar) {
            continue
          }

          const px = avatar.x * width
          const py = height * 0.88

          context.fillStyle = "#38bdf8"
          context.fillRect(px - 22, py - 10, 44, 20)
          context.fillStyle = "#ffffff"
          context.fillText(`${player.username} (${avatar.score})`, px, py - 16)
        }
      }

      rafId = requestAnimationFrame(draw)
    }

    rafId = requestAnimationFrame(draw)

    return () => {
      offFrame()
      cancelAnimationFrame(rafId)
    }
  }, [onEvent])

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 rounded-2xl bg-slate-950 p-4 text-white">
      <div className="flex items-center justify-between px-2">
        <h2 className="text-2xl font-bold">
          {cometDodgeManifest.icon} {cometDodgeManifest.name}
        </h2>
        <span className="text-2xl font-bold tabular-nums">
          {Math.ceil(timeLeft ?? 0)}s
        </span>
      </div>
      <canvas
        ref={canvasRef}
        width={960}
        height={480}
        className="w-full rounded-xl border border-white/10"
      />
    </div>
  )
}

const PlayerView = ({
  me,
  timeLeft,
  sendAction,
}: MinigamePlayerViewProps) => {
  const arenaRef = useRef<HTMLDivElement | null>(null)
  const lastDirRef = useRef<-1 | 0 | 1>(0)

  const { visual, hasMoved, handlers } = useVirtualThumbstick({
    containerRef: arenaRef,
    axis: "horizontal",
    onMove: ({ dx }) => {
      let dir: -1 | 0 | 1 = 0

      if (dx < -0.2) {
        dir = -1
      } else if (dx > 0.2) {
        dir = 1
      }

      if (lastDirRef.current !== dir) {
        lastDirRef.current = dir
        sendAction("move", { dir })
      }
    },
  })

  return (
    <div
      ref={arenaRef}
      role="application"
      aria-label="Comet Dodge steering area"
      onPointerDown={handlers.onPointerDown}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      style={{
        touchAction: "none",
        overscrollBehavior: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
      className="relative flex h-full min-h-0 w-full flex-1 cursor-grab touch-none flex-col justify-between overflow-hidden overscroll-none bg-slate-950 p-6 text-center text-white select-none active:cursor-grabbing"
    >
      <div className="pointer-events-none flex items-center justify-between text-sm text-white/70">
        <span>{me.username}</span>
        <span className="tabular-nums">{Math.ceil(timeLeft ?? 0)}s</span>
      </div>

      <VirtualThumbstickOverlay
        visual={visual}
        hasMoved={hasMoved}
        hint="Drag anywhere left or right"
      />
    </div>
  )
}

export const cometDodgeClientPlugin: MinigameClientPlugin = {
  manifest: cometDodgeManifest,
  HostView,
  PlayerView,
}
```

---

### Starter C: Team / Co-op Game (`assignTeams` + persistent rounds)

Splits the class into two balanced teams that persist across rounds (`kind: "persistent"`). Want whole-class vs. boss co-op instead? Use `ctx.assignTeams(1, ["The Class"])` and subtract damage from `sessionState.bossHp`!

`packages/minigames/src/games/tug-of-war/manifest.ts`:

```ts
import type { MinigameManifest } from "@razzia/common/types/game"

export const tugOfWarManifest: MinigameManifest = {
  id: "tug-of-war",
  name: "Rope Tug",
  description: "Two teams pull the rope toward their side across every round!",
  icon: "🪢",
  kind: "persistent",
  supportsVersus: true,
  supportsPractice: false,
  minPlayers: 1,
  defaultDurationSec: 15,
  devOnly: true,
}
```

`packages/minigames/src/games/tug-of-war/server.ts`:

```ts
import type {
  MinigameAward,
  MinigamePlayer,
  MinigameServerContext,
  MinigameServerPlugin,
} from "../../sdk"
import { tugOfWarManifest } from "./manifest"

const TEAM_NAMES = ["Sun Team", "Wave Team"] as const
const ROUND_DURATION_SEC = 15

interface TugSession {
  // Negative pulls toward Sun Team; positive pulls toward Wave Team.
  ropePosition: number
  teamByClient: Record<string, string>
  pullsByClient: Record<string, number>
}

const syncTeams = (ctx: MinigameServerContext<TugSession>): void => {
  const teams = ctx.assignTeams(2, TEAM_NAMES)

  for (const [teamId, members] of Object.entries(teams)) {
    for (const member of members) {
      ctx.sessionState.teamByClient[member.clientId] = teamId
    }
  }
}

const buildAwards = (
  sessionState: TugSession,
  players: readonly MinigamePlayer[],
): MinigameAward[] => {
  const awards: MinigameAward[] = []
  const maxPulls = Math.max(
    0,
    ...players.map((p) => sessionState.pullsByClient[p.clientId] ?? 0),
  )

  if (maxPulls > 0) {
    awards.push({
      id: "strongest-puller",
      title: "Powerhouse",
      subtitle: "Most rope pulls in the session",
      icon: "💪",
      winners: players
        .filter((p) => (sessionState.pullsByClient[p.clientId] ?? 0) === maxPulls)
        .map((p) => ({
          playerId: p.id,
          clientId: p.clientId,
          username: p.username,
          valueLabel: `${maxPulls} pulls`,
        })),
    })
  }

  if (sessionState.ropePosition !== 0) {
    const winningTeam =
      sessionState.ropePosition < 0 ? TEAM_NAMES[0] : TEAM_NAMES[1]

    awards.push({
      id: "winning-team",
      title: `${winningTeam} Wins!`,
      icon: "🏆",
      winners: players
        .filter((p) => sessionState.teamByClient[p.clientId] === winningTeam)
        .map((p) => ({
          playerId: p.id,
          clientId: p.clientId,
          username: p.username,
          valueLabel: winningTeam,
        })),
    })
  }

  return awards
}

const emitState = (ctx: MinigameServerContext<TugSession>): void => {
  ctx.emitToAll("state", {
    ropePosition: ctx.sessionState.ropePosition,
    teamByClient: { ...ctx.sessionState.teamByClient },
    pullsByClient: { ...ctx.sessionState.pullsByClient },
  })
}

export const tugOfWarServerPlugin: MinigameServerPlugin<TugSession> = {
  manifest: tugOfWarManifest,
  createSessionState: () => ({
    ropePosition: 0,
    teamByClient: {},
    pullsByClient: {},
  }),
  onRoundStart: (ctx) => {
    syncTeams(ctx)
    emitState(ctx)

    ctx.setTimer(
      ROUND_DURATION_SEC,
      () => {
        ctx.endRound({
          summaryTitle: "Rope Tug Checkpoint",
          awards: buildAwards(ctx.sessionState, ctx.players),
        })
      },
      (remainingSec) => ctx.emitToAll("timer", { timeLeft: remainingSec }),
    )
  },
  onPlayerAction: (ctx, player, action) => {
    if (action.type !== "pull") {
      return
    }

    const team =
      ctx.sessionState.teamByClient[player.clientId] ?? TEAM_NAMES[0]
    const delta = team === TEAM_NAMES[0] ? -1 : 1

    ctx.sessionState.ropePosition = Math.min(
      50,
      Math.max(-50, ctx.sessionState.ropePosition + delta),
    )
    ctx.sessionState.pullsByClient[player.clientId] =
      (ctx.sessionState.pullsByClient[player.clientId] ?? 0) + 1
    emitState(ctx)
  },
  onPlayerReconnect: (ctx, player) => {
    ctx.emitToPlayer(player.id, "state", {
      ropePosition: ctx.sessionState.ropePosition,
      teamByClient: { ...ctx.sessionState.teamByClient },
      pullsByClient: { ...ctx.sessionState.pullsByClient },
    })
  },
  onHostReconnect: (ctx) => emitState(ctx),
  getSessionAwards: (sessionState, players) =>
    buildAwards(sessionState, players),
}
```

`packages/minigames/src/games/tug-of-war/client.tsx`:

```tsx
import { useEffect, useState } from "react"
import type {
  MinigameClientPlugin,
  MinigameHostViewProps,
  MinigamePlayerViewProps,
} from "../../sdk/client-types"
import { tugOfWarManifest } from "./manifest"

interface TugSnapshot {
  ropePosition: number
  teamByClient: Record<string, string>
  pullsByClient: Record<string, number>
}

const isTugSnapshot = (payload: unknown): payload is TugSnapshot =>
  typeof payload === "object" &&
  payload !== null &&
  "ropePosition" in payload &&
  "teamByClient" in payload

const useTugSnapshot = (
  onEvent: MinigameHostViewProps["onEvent"],
): TugSnapshot => {
  const [state, setState] = useState<TugSnapshot>({
    ropePosition: 0,
    teamByClient: {},
    pullsByClient: {},
  })

  useEffect(
    () =>
      onEvent("state", (payload) => {
        if (isTugSnapshot(payload)) {
          setState(payload)
        }
      }),
    [onEvent],
  )

  return state
}

const HostView = ({
  roundNumber,
  timeLeft,
  onEvent,
}: MinigameHostViewProps) => {
  const state = useTugSnapshot(onEvent)
  const knotPercent = ((state.ropePosition + 50) / 100) * 100

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 rounded-2xl bg-slate-900 p-6 text-white">
      <div className="flex items-center justify-between">
        <h2 className="text-3xl font-bold">
          {tugOfWarManifest.icon} {tugOfWarManifest.name} (Round {roundNumber})
        </h2>
        <span className="text-2xl font-bold tabular-nums">
          {Math.ceil(timeLeft ?? 0)}s
        </span>
      </div>
      <div className="flex justify-between text-lg font-bold">
        <span className="text-amber-300">Sun Team</span>
        <span className="text-sky-300">Wave Team</span>
      </div>
      <div className="relative h-6 rounded-full bg-white/15">
        <div className="absolute top-0 bottom-0 left-1/2 w-1 bg-white/40" />
        <div
          className="absolute top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-400 shadow-lg transition-all duration-75"
          style={{ left: `${knotPercent}%` }}
        />
      </div>
    </div>
  )
}

const PlayerView = ({ me, sendAction, onEvent }: MinigamePlayerViewProps) => {
  const state = useTugSnapshot(onEvent)
  const myTeam = state.teamByClient[me.clientId] ?? "Sun Team"
  const myPulls = state.pullsByClient[me.clientId] ?? 0
  const isSun = myTeam === "Sun Team"

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={() => sendAction("pull")}
      onKeyDown={(event) => {
        if (event.repeat) {
          return
        }

        if (event.code === "Space" || event.key === "Enter") {
          event.preventDefault()
          sendAction("pull")
        }
      }}
      style={{ touchAction: "none", overscrollBehavior: "none" }}
      className={`flex h-full min-h-0 w-full flex-1 cursor-pointer touch-none flex-col items-center justify-between overflow-hidden overscroll-none p-6 text-center select-none active:brightness-110 ${
        isSun ? "bg-amber-500 text-slate-950" : "bg-sky-500 text-slate-950"
      }`}
    >
      <p className="pointer-events-none text-sm font-bold tracking-wider uppercase opacity-80">
        {myTeam}
      </p>
      <div className="pointer-events-none space-y-2">
        <p className="text-5xl font-black tracking-wide">PULL!</p>
        <p className="text-base font-bold opacity-80">Tap anywhere on screen</p>
      </div>
      <p className="pointer-events-none text-lg font-bold tabular-nums">
        Your pulls: {myPulls}
      </p>
    </div>
  )
}

export const tugOfWarClientPlugin: MinigameClientPlugin = {
  manifest: tugOfWarManifest,
  HostView,
  PlayerView,
}
```

---

### Starter D: Practice Mode Live Shared Projector Widget

Runs silently during untimed Practice Mode. Every correct answer fuels a shared class rocket on the projector while students keep practicing at their own pace.

`packages/minigames/src/games/class-rocket/manifest.ts`:

```ts
import type { MinigameManifest } from "@razzia/common/types/game"

export const classRocketManifest: MinigameManifest = {
  id: "class-rocket",
  name: "Class Rocket",
  description: "Every correct Practice answer fuels a shared rocket launch!",
  icon: "🚀",
  kind: "persistent",
  supportsVersus: false,
  supportsPractice: true,
  minPlayers: 1,
  devOnly: true,
}
```

`packages/minigames/src/games/class-rocket/server.ts`:

```ts
import type { MinigameServerContext, MinigameServerPlugin } from "../../sdk"
import { classRocketManifest } from "./manifest"

const FUEL_GOAL = 20

interface RocketSession {
  fuel: number
  attempts: number
  lastPilot: string
}

const emitRocket = (ctx: MinigameServerContext<RocketSession>): void => {
  ctx.emitToHost("rocket", {
    fuel: ctx.sessionState.fuel,
    goal: FUEL_GOAL,
    attempts: ctx.sessionState.attempts,
    lastPilot: ctx.sessionState.lastPilot,
  })
}

export const classRocketServerPlugin: MinigameServerPlugin<RocketSession> = {
  manifest: classRocketManifest,
  createSessionState: () => ({ fuel: 0, attempts: 0, lastPilot: "" }),
  // Required by interface even for Practice-only widgets.
  onRoundStart: (ctx) => emitRocket(ctx),
  onPracticeStart: (ctx) => {
    ctx.sessionState.fuel = 0
    ctx.sessionState.attempts = 0
    ctx.sessionState.lastPilot = ""
    emitRocket(ctx)
  },
  onPracticeAnswer: (ctx, event) => {
    ctx.sessionState.attempts += 1

    if (event.correct) {
      ctx.sessionState.fuel += 1
      ctx.sessionState.lastPilot = event.player.username
    }

    emitRocket(ctx)
  },
  onHostReconnect: (ctx) => emitRocket(ctx),
}
```

`packages/minigames/src/games/class-rocket/client.tsx`:

```tsx
import { useEffect, useState } from "react"
import type {
  MinigameClientPlugin,
  MinigamePracticeHostViewProps,
} from "../../sdk/client-types"
import { classRocketManifest } from "./manifest"

interface RocketState {
  fuel: number
  goal: number
  attempts: number
  lastPilot: string
}

const isRocketState = (payload: unknown): payload is RocketState =>
  typeof payload === "object" &&
  payload !== null &&
  "fuel" in payload &&
  "goal" in payload

const PracticeHostView = ({ onEvent }: MinigamePracticeHostViewProps) => {
  const [state, setState] = useState<RocketState>({
    fuel: 0,
    goal: 20,
    attempts: 0,
    lastPilot: "",
  })

  useEffect(
    () =>
      onEvent("rocket", (payload) => {
        if (isRocketState(payload)) {
          setState(payload)
        }
      }),
    [onEvent],
  )

  const percent = Math.min(100, Math.round((state.fuel / state.goal) * 100))

  return (
    <div className="flex w-full flex-col gap-3 rounded-2xl bg-slate-900 p-5 text-white shadow-lg">
      <div className="flex items-center justify-between">
        <h3 className="text-xl font-bold">
          {classRocketManifest.icon} {classRocketManifest.name}
        </h3>
        <span className="font-bold text-emerald-300 tabular-nums">
          {state.fuel} / {state.goal} fuel
        </span>
      </div>
      <div className="h-4 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-emerald-400 transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-sm text-white/70">
        {state.lastPilot
          ? `Last boost from ${state.lastPilot}`
          : "Answer sentences to fuel the rocket!"}
      </p>
    </div>
  )
}

const IdleView = () => (
  <div className="rounded-xl bg-slate-900 p-4 text-center text-white">
    This widget runs during Practice Mode.
  </div>
)

export const classRocketClientPlugin: MinigameClientPlugin = {
  manifest: classRocketManifest,
  HostView: IdleView,
  PlayerView: IdleView,
  PracticeHostView,
}
```

---

## 4.5 Animated Character Avatars & Accessories (`drawAvatar`)

Every `MinigamePlayer` automatically carries the student's chosen character and accessory (chosen live in the Waiting Room or auto-assigned on join):

- `player.avatar?: string` — ID from `BUILTIN_AVATARS` (e.g. `"bloop"`, `"paddles"`, `"crumb"`, `"foxy"`)
- `player.accessory?: string` — ID from `BUILTIN_ACCESSORIES` (e.g. `"none"`, `"crown"`, `"shades"`, `"bowtie"`, `"propeller"`)

For **60 fps HTML5 Canvas games** (like Robot Run), import `drawAvatar` and `preloadAvatarAssets` from `@razzia/minigames/sdk/client-types` (never from `server.ts`!):

```ts
import {
  drawAvatar,
  preloadAvatarAssets,
} from "../../sdk/client-types"

// Call once when HostView mounts so PNG heads & SVG accessories are cached:
preloadAvatarAssets(
  players.map((p) => p.avatar ?? "bloop"),
  players.map((p) => p.accessory ?? "none"),
)

// Inside your requestAnimationFrame render loop:
drawAvatar(ctx, {
  avatarId: player.avatar,
  accessoryId: player.accessory,
  x: screenX,
  y: screenY,
  size: 84,
  pose: "run", // "idle" | "run" | "jump" | "duck" | "stumble" | "celebrate"
  outfit: "casual", // Core: "casual" (default) | "spacesuit" | "sporty"
                    // Shared closet: "chef" | "miner" | "explorer" | "knight" | "hero" | "pirate"
  // outfitColor: "#6366F1", // Optional team/trim accent override
  // customOutfit: { ... },  // Optional game-specific outfit or extended shared outfit
  timeSec: elapsedSec,
  facing: 1, // 1 = right, -1 = left (side poses only; idle/celebrate stay front-facing)
  label: player.username,
  // showLimbs defaults to true for moving poses and false for "idle"
  // showShadow / showDust default to true when the body is shown
  // labelPosition defaults to "top" with a body and "bottom" when head-only
})
```

`drawAvatar()` automatically switches between the **front-facing upright chibi body** (`pose: "idle" | "celebrate"`) and the **organic curved side-profile action rig** (`pose: "run" | "jump" | "duck" | "stumble"`), using harmonized per-character palettes (raglan hoodie/crewneck, tapered joggers, low-top sneakers, and character-colored chibi hands; `"spacesuit"` uses pearl suit mitts and a chest pack; `"sporty"` uses athletic shorts, white socks, and a jersey stripe).

**Shared Outfit Closet (`packages/minigames/src/sdk/outfits.ts`):**
Every mini-game can reuse shared themed costumes via `outfit: "<id>"` or import `SHARED_OUTFITS` from `../../sdk/client-types`:
- `"chef"` (white coat + apron), `"miner"` (flannel + denim overalls), `"explorer"` (khaki jacket + leather belt), `"knight"` (silver tunic + animated royal cape), `"hero"` (cobalt suit + animated crimson cape), and `"pirate"` (cream shirt + crimson waist sash).
- When a future game invents a reusable theme, add it to `packages/minigames/src/sdk/outfits.ts` (and list it here) so every other mini-game can use it too.
- Pass `outfitColor` alongside any shared outfit to tint its `trim` accent (great for team colors).

**Custom & Extended Game Outfits (`customOutfit`):**
A game can define a one-off themed outfit inline, or spread a shared preset and attach game-specific props:

```ts
import {
  drawAvatar,
  SHARED_OUTFITS,
  type CustomAvatarOutfit,
} from "../../sdk/client-types"

const BAKER_WITH_SPATULA: CustomAvatarOutfit = {
  ...SHARED_OUTFITS.chef,
  // torsoStyle: "hoodie" | "stripe" | "chest-pack" | "apron" | "overalls" | "belt" | "none"
  // colors: { shirt, sleeves, pants, shoes, shoeSole, trim, socks, hands }
  // Omitted `colors.hands` preserves each character's natural bodyColor!
  render: {
    // behindBody: (info) => { /* capes, wings, jetpacks */ },
    // torsoOverlay: (info) => { /* custom crest, badge, sash */ },
    inFront: ({ ctx, frontHand, size }) => {
      ctx.translate(frontHand.x, frontHand.y)
      ctx.rotate(frontHand.angle)
      ctx.fillStyle = "#CBD5E1"
      ctx.fillRect(0, -size * 0.015, size * 0.14, size * 0.03)
    },
  },
}

drawAvatar(ctx, {
  avatarId: player.avatar,
  accessoryId: player.accessory,
  x: screenX,
  y: screenY,
  size: 84,
  pose: "run",
  customOutfit: BAKER_WITH_SPATULA,
})
```

For vehicle-mounted games (minecarts, planes, boats), pass `showLimbs: false` to render only the character's head and accessory and draw the custom body/vehicle underneath.

For **HTML/React UI** (`@razzia/web/components/AvatarCharacter`), `<AvatarCharacter />` defaults to `bodyMode="none"` (clean head + accessory only for leaderboards, room lists, podium rows, and compact badges). The player lobby uses `bodyMode="full"` (front-facing animated body), and the avatar picker modal uses `bodyMode="peek"` paired with `<AvatarPeekHands />` so the character peeks over the white card edge.

To add new built-in Nano Banana characters later without duplicating existing concepts, invoke the project skill `.agents/skills/razzmatazz-avatars/SKILL.md`.

---

## 4.6 Music & Sound Effects

Mini-games can optionally include background music and arcade SFX following these conventions:

- **Asset location:** Store per-game audio under `packages/web/public/sounds/<game-id>/` (served at `/sounds/<game-id>/<file>.mp3`), for example `bgm.mp3` plus short named SFX files (such as `warning.mp3`, `splash.mp3`, `celebrate.mp3`).
- **Projector-only playback:** Play music and SFX **only** in `HostView` (never in `PlayerView`, so classroom student devices stay silent and don't clash). For `PracticeHostView`, stick to short SFX only — `PracticeDashboard` already loops `/sounds/answersMusic.mp3`.
- **Zero-dependency audio pool & volume sync:**
  - Use native `HTMLAudioElement` (no new npm packages; keep audio code strictly client-side, never imported from `server.ts`).
  - Read initial `{ volume, muted }` from `window.localStorage.getItem("razzia_audio_settings")` and expose a quick mute/unmute toggle in the `HostView` HUD.
  - Apply a short anti-spam cooldown (~80–150 ms) on rapid SFX triggers, cap simultaneous copies of the same SFX, and use a simple priority order so minor ticks never drown out warnings or victory fanfares.
  - Briefly duck `bgm.mp3` volume (roughly 8–10 dB / ~35–40% volume for ~0.2 s) on major hits, warnings, or victory fanfares so key cues cut through cleanly.
  - Catch autoplay rejections (`audio.play().catch(() => {})`), and pause/clean up all audio elements on unmount.
- **PWA size budget, loudness normalization & seamless loops:** `packages/web/vite.config.ts` precaches `**/*.mp3` via Workbox, so always loudness-normalize and compress audio assets with `ffmpeg` (~96–128 kbps MP3; keep looping `bgm.mp3` around 30–60s / ≤ 1 MB and each SFX trimmed / ≤ 60 KB). Use `ffmpeg`'s `acrossfade` filter on Suno/Gemini tracks so `bgm.mp3` loops seamlessly without an audible seam or jump.
- **Generation tools:**
  - Looping instrumental BGM: Suno (`audio-create` + `audio-download`) or Gemini API music generation (`gemini-api music`, via the `gemini-api-cli` skill).
  - Cartoon/arcade SFX: ElevenLabs (`sound-effects` skill, `mp3_44100_128`).
  - Confirm with the user before spending paid API or download credits if audio generation was not already approved for the task.

---

## 4.7 Custom Artwork & No-Emoji Rule

Do **not** use Unicode emojis anywhere in Razzmatazz mini-games. Aim for **visual harmony** with the built-in avatars rather than locking every game to one identical look:

- **No emojis in mini-game UI or Canvas:** Never put Unicode emojis (`🔥`, `🏆`, `👏`, `⚡`, etc.) in `HostView`, `PlayerView`, `PracticeHostView`, HUD badges, buttons, banners, props, obstacles, pickups, or particle effects.
- **Chunky cartoon harmony by default, custom game themes welcome:**
  - **Props, pickups, badges, and icons** that sit right next to avatars should default to the same friendly, chunky cel-shaded Nano Banana cartoon feel (`#1E293B` outlines, bold readable colors, soft shading, `NOT scary`, zero text/watermarks — see `stylePrompt` in `packages/common/src/avatars/prompts.json` and `.agents/skills/razzmatazz-avatars/SKILL.md`).
  - **Backgrounds, arenas, tiles, and world themes** are free to match each game's own cohesive art direction (for example, retro sci-fi lab, storybook island, chunky pixel arcade, volcanic stone arena, or tabletop board game).
  - **Keep avatars popping cleanly:** Whatever style a game chooses, keep strong figure-ground contrast behind players and avoid photorealistic textures or busy visual clutter so the `#1E293B`-outlined avatars read instantly from the back of the classroom.
  - Generate isolated sprites/icons on a clean solid `#F1F5F9` backdrop for easy cutout.
- **Tool & billing rule:** Always try the built-in `image-generator` subagent first (zero API billing). Whenever `image-generator` hits quota/capacity limits or stops working (e.g., HTTP 429/503/unavailable), automatically fall back to the `gemini-api` CLI (`gemini-api-cli` skill) without waiting for user permission.
- **Asset storage, cutout & PWA budget:**
  - Save transparent PNG cutouts under `packages/web/public/images/<game-id>/` (served at `/images/<game-id>/<asset>.png`).
  - Strip the solid `#F1F5F9` backdrop cleanly (reuse `.agents/skills/razzmatazz-avatars/scripts/process_avatar.py` for 256×256 square sprites/icons, or an equivalent flood-fill cutout for non-square props/backgrounds) and visually inspect each cutout with `read_file` on a dark background to confirm zero grey halo.
  - Keep PNGs reasonably sized (e.g., 128–256px for icons/props, ≤ 1024px for full-arena textures/backdrops) because `packages/web/vite.config.ts` precaches `**/*.png` via Workbox.
- **Simple UI chrome icons:** For plain utility controls (mute/unmute, arrows, play/pause, close), use `lucide-react` icons or clean custom SVG — never emojis.
- **Note on `award.icon` vs. `manifest.icon`:** `award.icon` **does** support image paths starting with `"/"` (e.g., `"/images/<game-id>/trophy.png"`), rendered via `AwardBadgeIcon`. `manifest.icon` is still rendered as plain text (including inside native `<select>` `<option>` tags), so keep `manifest.icon: ""` rather than emojis or raw image paths.

---

## 4.8 Player Screen Layout & Touch Controls

`GameWrapper` and `MinigamePlayer` already hand `PlayerView` the entire `h-dvh w-full` viewport with no top or bottom chrome, and the Sandbox tablet preview frames `PlayerView` edge-to-edge in a `4:3` landscape screen. On the projector side, `MinigameHost` hands `HostView` `min-h-0 w-full max-w-[1680px] flex-1` (`px-3 pt-0 pb-3 sm:px-5`), so arena/canvas `HostView`s should fill `flex h-full min-h-0 w-full flex-1 flex-col` without cramped `max-w-5xl` / `max-w-6xl` caps. Follow these rules on every `PlayerView` (and Canvas view):

1. **Full-Screen Edge-to-Edge `PlayerView` (No Boxed Cards):**
   - Root container MUST fill 100% of the available screen with an opaque background or canvas:
     ```tsx
     className="flex h-full min-h-0 w-full flex-1 overflow-hidden overscroll-none select-none ..."
     ```
   - **Never** wrap the root of `PlayerView` in a centered card (`mx-auto`, `max-w-*`, outer `rounded-*`, outer `border`, outer `shadow-*`, or outer margin) that leaves a gap or lets the Razzmatazz background peek through around the edges or corners.
   - Internal HUD pills, counters, and inner choice grids can still use rounded/bordered styling inside the full-bleed root.

2. **Canonical Touch-Anywhere Joystick (Shared SDK Component):**
   - Whenever a game uses a virtual joystick, thumbstick, or directional drag control (movement, steering, aiming), **always** import `useVirtualThumbstick` and `VirtualThumbstickOverlay` from `../../sdk/client-types` (never from `server.ts`). This guarantees every game shares the exact same look and feel.
   - **Translucent circular joystick with fixed first-touch anchor:** Renders a frosted white outer ring with 4 cardinal triangles, a darker translucent recessed socket, and a purple thumb knob (`axis: "both" | "horizontal" | "vertical"`). While idle it sits at the bottom-center; when the player touches anywhere on the play surface, the bottom-center joystick disappears and anchors right at the first touch point (clamped inside screen edges, staying put until finger release), then reappears at the bottom-center when lifted — with consistent translucency in both locations.
   - **Never** hand-roll a custom joystick/D-pad graphic or lock movement to a small corner box. Secondary overlay buttons automatically avoid hijacking drags when inside `<button>` elements (and calling `event.stopPropagation()` on `onPointerDown` keeps them isolated).
   ```tsx
   const arenaRef = useRef<HTMLDivElement | null>(null)
   const { visual, hasMoved, handlers } = useVirtualThumbstick({
     containerRef: arenaRef,
     enabled: canControl,
     axis: "both", // Or "horizontal" / "vertical"
     onMove: ({ dx, dy }) => sendAction("move", { dx, dy }),
   })

   return (
     <div
       ref={arenaRef}
       {...handlers}
       style={{ touchAction: "none", overscrollBehavior: "none" }}
       className="relative flex h-full min-h-0 w-full flex-1 touch-none overflow-hidden overscroll-none select-none"
     >
       {/* Game canvas / world */}
       <VirtualThumbstickOverlay visual={visual} hasMoved={hasMoved} />
     </div>
   )
   ```

3. **Tap-Anywhere Screen Action (No Redundant Single-Action Click Buttons):**
   - Whenever a game's core input is a single tap/click or press-and-hold action (drop, jump, flap, pull, tap, fire), **do not** place a dedicated button on screen just for clicking unless buttons serve a real distinct purpose (such as multiple choices, separate lanes/ingredients, or distinct secondary actions).
   - Instead, bind `onPointerDown` (and `onPointerUp`/`onPointerCancel` for hold mechanics) directly to the entire full-screen play surface, plus a `Space`/`Enter` keyboard fallback for desktop and Sandbox testing. Show clean visual feedback or a brief prompt (see `packages/minigames/src/games/sky-high-stackers/client.tsx` and `_template/client.tsx`).

4. **Map-Based Camera Zoom (Show the Whole Map When It Fits):**
   - For arena/map games where players run around a map (like `floor-is-lava` or `crown-chase`), compute `fitMapZoom = Math.min((width - padX) / mapWidth, (height - padY) / mapHeight)` and **show the entire map centered in the viewport** whenever the screen allows it at a readable scale (which is usually true on landscape tablets).
   - Only zoom in closer and smoothly follow the player's avatar (clamped to map bounds) on compact screens (like narrow phones) or intentionally large scrolling worlds where fitting the whole map would shrink avatars below a comfortable readable size (~28–32 px on screen).
   - Showing the full map lets students read hazards, goals, and other players without blind spots.

5. **Projector Mini-Tutorial & Touch-First Variety:**
   - Define `tutorial` in `manifest.ts` with as many instructions as needed — **typically 2–4 slides, max 4**. Each slide has a **one-sentence explanation** (`text`) and a **real 16:9 in-game screenshot** (`image: "/images/<game-id>/tutorial-1.webp"` or `.jpg`) captured live from `/manager/sandbox` (`HostView` / `PlayerView` showing the actual tiles, hazards, pickups, HUD, or tablet controls in action — optionally with clean callout rings/arrows composited on top).
   - **Do NOT generate AI illustrations to explain UI or gameplay mechanics** (students should recognize the exact visuals they are about to play; only an optional Slide 1 pure theme/story opener may use generated art). Compress each 960×540 slide as `.webp` or `.jpg` (target **≤ 150 KB** per slide, avoiding ~700 KB PNGs that bloat the PWA precache).
   - Razzmatazz automatically shows this Kahoot-style **How to play** slideshow (`1/N`, Previous / Next / Start Game / Skip tutorial) on the projector before the game's first round in a session while student tablets show a `"Get Ready!"` loading screen. Repeat rounds skip straight to the 3-second countdown.
   - Before defaulting to a joystick, consider whether swipe, flick, drag-target, or whole-screen one-tap fits the mechanic better — varying input styles keeps Party Mix fresh and feels native on tablets.

6. **Classroom Forgiveness Mechanics:**
   - Elementary students play on tablets over classroom Wi-Fi, so tune timing and collisions slightly in the player's favor: add ~100–150 ms input buffering on taps/jumps, brief coyote time on edges/platforms, and slightly generous hitboxes for pickups and near-misses so losses always feel fair.

7. **Sharp Retina Canvas Rendering (`devicePixelRatio`):**
   - Size every HTML5 Canvas backing store to the display's DPR (capped at `2` to keep older classroom tablets smooth at 60 fps) and draw in CSS pixels so lines and avatars stay crisp on iPads and projectors:
   ```ts
   const dpr = Math.min(window.devicePixelRatio > 0 ? window.devicePixelRatio : 1, 2)
   canvas.width = Math.round(cssWidth * dpr)
   canvas.height = Math.round(cssHeight * dpr)
   ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
   ```

---

## 5. Guardrails (Avoid Broken Builds)

Keep these rules front and center whenever you or an AI writes a mini-game:

1. **NEVER import React or `.tsx` in `server.ts` or `server-registry.ts`.**
   The backend is bundled by `esbuild` for Node. Any `.tsx` or `react` import pulled into `server-registry.ts` breaks `pnpm build`.
2. **NEVER call raw `setInterval` or `setTimeout` inside `server.ts`.**
   Always use `ctx.startLoop`, `ctx.setTimer`, and `ctx.setTimeout` so loops and timers are automatically cancelled when a round ends, skipped, or destroyed in the sandbox.
3. **Follow strict TypeScript compiler flags** (`packages/minigames/tsconfig.json`):
   - `strict: true` and `strictNullChecks: true`
   - `verbatimModuleSyntax: true` — use `import type` for type-only imports
   - `erasableSyntaxOnly: true` — no TS `enum` or constructor parameter properties (use union types / `as const` objects)
   - `noUnusedLocals: true` and `noUnusedParameters: true`
   - `noFallthroughCasesInSwitch: true`
4. **Follow `.oxlintrc.json` rules** (enforced by `pnpm lint`):
   - `max-params: 3` (pass an object if a helper needs more values)
   - `max-nested-callbacks: 3`
   - Double quotes (`"`), no semicolons, Unix line endings
   - No `any`, no `!` non-null assertions, no `i++` (use `i += 1`)
   - Put comments on their own line above code, starting with a capital letter
   - Always use `{}` around `if` / `for` bodies, and prefer `??` over `||` for nullish defaults
5. **Always terminate rounds cleanly with balanced per-round pacing.**
   Every Versus mini-game must call `ctx.endRound(...)` from a `ctx.setTimer(...)` callback or a win condition — never leave students stuck on `MINIGAME_ACTIVE`. Razzmatazz's host-owned soft session timer relies on each round ending cleanly via `ctx.endRound(...)` (do not implement an internal multi-minute session timer inside the mini-game). Avoid cramming 3–5 heats or turns into a single 80–95s `intermission` when the game fits a ~45s `kind: "persistent"` **Escalating Campaign** (1 round or 2 quick heats per visit, scaling across Rounds 1–6 and repeating Tier 6 with layout/pattern variations on Round 7+) or a **Persistent Builder** across quiz cycles.
6. **Validate and clamp all `action.payload` inputs on the server.**
   Treat `action.payload` as untrusted `unknown` from student devices. Check field types with `typeof` and clamp numbers (see `getTapAmount` in `_template/server.ts`).
7. **Support reconnects.**
   Implement `onPlayerReconnect` (send current snapshot to `player.id`) and `onHostReconnect` (send snapshot via `ctx.emitToHost`) so a refreshed tablet or projector recovers immediately.
8. **Respect the equal-footing & equal-allotment rule.**
   Never read or request quiz scores, accuracy, streaks, or response speed to give gameplay advantages inside a Versus mini-game. Never give faster or higher-scoring students more blocks, pieces, or resources — in Persistent Builder games, every student gets the exact same fixed allotment per round simply by reaching that round.
9. **No emojis — use Nano Banana artwork (or `lucide-react` for UI chrome).**
   Default props/icons next to avatars to Razzmatazz's chunky `#1E293B`-outlined cartoon style, while allowing each game its own cohesive world theme as long as avatars stand out cleanly with no photorealistic/noisy clutter behind them (Section 4.7). Generate with the `image-generator` subagent and store clean PNGs under `packages/web/public/images/<game-id>/`.
10. **Full-screen `PlayerView` & touch-anywhere controls.**
    Make `PlayerView` fill the viewport edge-to-edge (`h-full min-h-0 w-full flex-1`, no outer `max-w-*`, `rounded-*`, `border`, or gap showing the background). For directional/joystick games, use the shared `useVirtualThumbstick` + `VirtualThumbstickOverlay` from `../../sdk/client-types` (translucent circular joystick with frosted ring and purple knob; sits at bottom-center when idle, moves to the first touch point while dragging at the same translucency, and returns to bottom-center on release). For single-action tap/hold games, make the whole screen the tap target instead of drawing a redundant click button. For map/arena games where players run around a map, show the entire map on screen whenever the viewport allows a readable scale (Section 4.8).
11. **Performance guardrails (20 Hz server & 60 fps Canvas).**
    Avoid repeating the server broadcast and client rendering bottlenecks found in early prototypes:
    - **No `emitFrame` inside `onPlayerAction`:** When a game runs a `ctx.startLoop(...)` frame loop, mutate state on input (optionally emit a tiny targeted feedback event like `hitResult`, `sliceFx`, or `player-state`) and let the loop coalesce full room `"frame"` broadcasts.
    - **Snapshot `ctx.players` & use cursors:** `ctx.players` clones the roster on each read. Hoist `const { players } = ctx` once at the top of each tick instead of calling it inside inner loops, and advance a cursor index for chronological arrays (notes, obstacles, waves) instead of re-scanning from index `0`.
    - **Throttle React HUD state with `useThrottledFrame`:** Never call `setFrame(payload)` on every 20 Hz packet. Keep Canvas state updated immediately via `onFrame` ref mutation and let `useThrottledFrame` commit React HUD state at ~250 ms (or immediately on phase transitions):
      ```tsx
      const hudFrame = useThrottledFrame({
        onEvent,
        isFrame: isMyGameFrame,
        getPhase: (f) => f.phase,
        onFrame: (f) => {
          applyFrameToWorld(worldRef.current, f)
        },
      })
      ```
    - **Cache static Canvas art & batch strokes:** Pre-render static floors, tile walls, vignettes, and tank frames onto an offscreen `<canvas>` rebuilt only on resize or theme/phase change. Batch grid/tile lines into a single `beginPath()` + `stroke()`, avoid per-entity `ctx.shadowBlur` inside 60 fps loops (use layered translucent strokes/fills instead), hoist `new Intl.Collator()`, and cache derived layouts per `(snapshot, players)` instead of sorting every `requestAnimationFrame`.
    - **Cull zoomed cameras & cap crowded `HostView` renders:** Pass padded `cullBounds` into world renderers when `PlayerView` zooms in on a map, and cap simultaneous full-avatar draws on `HostView` with a `+{N}` overflow badge.
    - **No hand-rolled dual drag listeners:** Always use `useVirtualThumbstick` instead of attaching both React `onPointerMove` and `window` `pointermove` listeners (which double-fires without `event.stopPropagation()`).

---

## 6. Testing in Sandbox (`/manager/sandbox`)

Build with `devOnly: true` first, then run through this checklist in `/manager/sandbox`:

1. **Select your game**: Open the Manager dashboard and navigate to **Sandbox** (`/manager/sandbox`), then choose your `devOnly: true` game.
2. **Add bots**: Spawn 4–8 bots so you can watch team balancing, crowd behavior, and tie-breaking without needing extra devices.
3. **Inspect `HostView` + `PlayerView` side by side**: Click **Start Round** and verify the projector view and tablet (landscape) player preview both render cleanly, respond to actions, and count down properly.
4. **Test multi-round persistence**: For `kind: "persistent"` games, play Round 1 to summary, then click **Start Round** again for Round 2 and confirm `sessionState` totals and team assignments persist. Use **Reset Session** to confirm `createSessionState()` wipes cleanly.
5. **Simulate Practice answers**: If `supportsPractice: true`, switch to Practice mode in the Sandbox and click the simulate buttons (correct/wrong) to verify `PracticeHostView` updates live.
6. **Preview the Award Ceremony**: Trigger **Preview Awards** to check your `MinigameAward` titles, icons, multi-winner tie layouts, and `valueLabel` formatting.
7. **Test on a real tablet (landscape)**: Join the Sandbox session using the shown PIN/QR code from a real tablet in landscape orientation (and optionally a phone) to check wide touch layout, thumb tap targets, and scroll lock.
8. **Watch the Event Log**: Inspect `c2s` / `s2c` events if anything looks stuck or spams too often.
9. **Visual Screenshot Inspection**: When browser/screenshot tools are available, capture and visually inspect actual frames of `HostView` and landscape-tablet `PlayerView` in `/manager/sandbox` (never assume code looks right without seeing the rendered screen). For major visual polish passes, an optional blind A/B critique (comparing before/after captures side by side) can help catch subtle layout or contrast issues.

### Post-Build Blind Polish Loop (Runs While `devOnly: true`)

Run this loop right after your initial build passes unit tests — **keep `devOnly: true`** the entire time so the game stays safely inside `/manager/sandbox` (never flip `devOnly: false` just to run this loop):

- **Setup once:** Detect Playwright and reuse one local dev server (`localhost:3000`/`3001`) across cycles (only restart if server-side changes do not reload cleanly); always stop the dev server cleanly at the end.
- **Up to 3 Review → Fix → Verify cycles** (target `>= 9/10` in all 4 categories), followed by **one final blind re-score pass**:
  1. Capture fresh `/manager/sandbox` screenshots (4–6 bots active) of `HostView` (projector) and landscape-tablet `PlayerView` during active play, plus countdown, round wrap, and tutorial slides if present.
  2. Launch fresh, independent, read-only subagents in parallel via `invoke_subagent` (**never** reuse prior reviewers via `send_message`). Run all 4 in Cycle 1; in later cycles and the final pass, only re-run categories that scored `< 9/10` or had meaningful edits:
     - **Classroom Fun & Elementary UX:** instant clarity for elementary students, strict equal footing / equal allotments, forgiving tablet/Wi-Fi feel, zero long sit-outs, archetype pacing, and 6-round scaling + Round 7+ variation.
     - **Projector & Tablet Visual Polish:** graded from real screenshots — widened `HostView` back-of-room readability (no cramped caps or header overlaps), full-bleed landscape `PlayerView`, high-contrast avatars, zero emojis, clean cutouts, sharp Retina Canvas, canonical SDK joystick / tap-anywhere controls, and distinct real-screenshot tutorial slides matching their exact captions (no reused frames).
     - **Game Feel, Juice & Audio:** telegraphing, hit/score feedback, particles/motion, 2–3s in-canvas wrap beat (for persistent games), multi-winner `getSessionAwards`, and balanced projector-only BGM/SFX (seamless loop, ducking, anti-spam cooldowns, pitch/tone polish, silent `PlayerView`).
     - **Engineering, SDK & Performance:** Section 5 compliance, reconnect & late-join safety, payload clamping, no `emitFrame` on player taps, `ctx.players` snapshotted once per tick, `useThrottledFrame`, offscreen static backdrop caching, no per-entity `shadowBlur`, `cullBounds`, overflow/bucket checks, and 3-bot simulation coverage.
  3. **Strict blind-review rule:** Never tell any subagent the cycle/round number, prior scores, recent fix list, or the `>= 9/10` stop threshold — give each reviewer only the current game files, fresh screenshots, `MINIGAME_SDK.md` + `SKILL.md`, and its single rubric.
  4. **Always fix & verify:** Show a compact scorecard table. If any category is `< 9/10`, implement its high-impact fixes (**including after Cycle 3** — never leave actionable fixes unapplied), keep edits scoped to the game folder + assets (no unapproved paid API credits), verify (`oxlint`, `types`, `pnpm test`, `pnpm build`), and re-capture for the next blind pass.

### Before graduating from `devOnly: true`

1. Run a fast **headless 3-bot simulation** inside `packages/minigames/src/games/<id>/server.test.ts` (since `server.ts` is pure Node, hundreds of ticks run in milliseconds):
   - **Random bot**: sends valid/noisy random actions to catch crashes, `NaN` values, and dead ends.
   - **Greedy bot**: spams or optimizes the strongest obvious action to expose dominant exploits or runaway scores.
   - **Careful bot**: plays cleanly/defensively to prove the round is winnable and terminates cleanly via `ctx.endRound(...)`.
2. Check the **Performance Guardrails** (Section 5, Rule 11):
   - Sandbox Event Log does not spam full `"frame"` broadcasts on every player tap/input.
   - `ctx.players` is snapshotted once per tick and chronological arrays use advancing cursors.
   - Client views use `useThrottledFrame` instead of raw 20 Hz `setFrame`, cache static Canvas backdrops offscreen, batch tile/grid strokes, avoid per-entity `ctx.shadowBlur`, cull zoomed `PlayerView` cameras, and cap crowded `HostView` avatar draws.
3. Confirm the **Post-Build Blind Polish Loop** above reached `>= 9/10` across all 4 categories (or you are happy with the final Cycle 3 re-score).
4. Run verification from the repo root:
   ```bash
   pnpm lint
   pnpm test
   pnpm build
   ```
   (`pnpm build` verifies **both** the Vite web bundle and the esbuild `@razzia/socket/dist/index.cjs` server bundle.)
5. Flip `devOnly: true` to `devOnly: false` (or delete the field) in `manifest.ts`.
6. Re-run `pnpm build` and deploy as usual. Your game will now appear in live classroom lobbies (and Party Mix if `supportsVersus: true`).

---

## 7. Ready-to-Copy Vibe-Coding Prompt Template

Paste this block into your AI coding assistant and fill in the bracketed fields:

````text
Build a new Razzmatazz classroom mini-game following MINIGAME_SDK.md.

Game Idea:
- ID (folder name): [e.g., volcano-hop]
- Name & Icon: [e.g., Volcano Hop 🌋]
- Archetype & Kind: [Escalating Campaign (persistent, ~45s/round, scales R1–R6 + Tier-6 variations R7+) | Persistent Builder (persistent, 15–30s/round, equal fixed allotment) | Quick Arcade (intermission, 45–60s/round)]
- Modes: [supportsVersus: true/false, supportsPractice: true/false]
- Round duration: [e.g., 45 seconds]
- Core mechanic: [1-3 sentences describing what players tap/move on landscape tablets and what the projector shows]
- Win condition & awards: [e.g., Top Survivor, Fastest Jump, Winning Team — support ties via winners[]]

Rules & Constraints:
1. Create ONLY:
   - packages/minigames/src/games/<id>/manifest.ts
   - packages/minigames/src/games/<id>/server.ts
   - packages/minigames/src/games/<id>/client.tsx
2. Register the plugin with 2 lines in:
   - packages/minigames/src/server-registry.ts (wrap with eraseServerPlugin)
   - packages/minigames/src/client-registry.ts
3. Set devOnly: true so I can test it in /manager/sandbox first.
4. Keep strict Node/React separation: NO React or .tsx imports in server.ts or server-registry.ts.
5. Never use raw setInterval/setTimeout; only use ctx.startLoop(hz, dtSec => ...), ctx.setTimer(...), and ctx.setTimeout(...).
6. Do NOT add any new npm dependencies; use TypeScript + React 19 + Tailwind CSS (and HTML5 Canvas if real-time).
7. Enforce strict equal footing: quiz scores, accuracy, and speed must NEVER grant gameplay boosts, head starts, or extra resources. In Persistent Builder games, every student receives the exact same fixed allotment per round (e.g., 5 blocks or 3 puzzle pieces).
8. Key persistent state by player.clientId, validate/clamp unknown action.payload values on the server, always end the round via timer or win condition, and implement onPlayerReconnect + onHostReconnect. For `kind: "persistent"` games, scale difficulty across Rounds 1–6 via `ctx.roundNumber` and repeat Tier 6 max difficulty with fresh map/pattern variations on Round 7+ (Escalating Campaign) or carry builds/murals in `sessionState` (Persistent Builder), hold a brief 2–3s in-canvas wrap beat before calling `ctx.endRound({ awards: [], playerStats })`, and return all final winners & badges from `getSessionAwards` (live classroom sessions automatically skip mid-game `MINIGAME_SUMMARY` for persistent games).
9. Follow strict TS flags (verbatimModuleSyntax, erasableSyntaxOnly, noUnusedLocals, noUnusedParameters) and .oxlintrc.json (max-params: 3, no semicolons, double quotes, no any, no !, no ++, capitalized comments on lines above).
10. Fill the widened `HostView` projector wrapper (`min-h-0 w-full max-w-[1680px] flex-1`, `px-3 pt-0 pb-3 sm:px-5`) using `flex h-full min-h-0 w-full flex-1 flex-col` without cramped `max-w-5xl`/`max-w-6xl` caps on arena/canvas views or vertical scrolling. Make PlayerView full-screen edge-to-edge (h-full min-h-0 w-full flex-1 with opaque bg/canvas, NO outer max-w-*, rounded-*, border, or background peek-through). If movement uses a joystick/thumbstick/drag, import and use the shared `useVirtualThumbstick` + `VirtualThumbstickOverlay` from `../../sdk/client-types` so every game shares the exact same translucent circular joystick (frosted white outer ring, 4 directional triangles, dark socket, purple knob; sits at bottom-center when idle, moves to the first touch point while dragging at the same translucency, and returns to bottom-center on release). If input is a single tap/click/hold action, bind it to the entire screen instead of adding a redundant single-purpose button (only use buttons when they serve distinct purposes like choices, lanes, or secondary actions). If it is a map/arena game where players run around a map, fit the entire map on screen whenever the viewport allows a readable scale (especially on landscape tablets), only zooming in to follow the player on smaller screens. Consider swipe/flick/drag-target/one-tap before defaulting to a thumbstick, include ~100–150 ms input buffering / coyote time / generous hitboxes, and scale Canvas backing stores by `Math.min(window.devicePixelRatio || 1, 2)` with `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`.
11. Define `manifest.tutorial` with as many slides as needed (typically 2–4, max 4), each with a one-sentence `text` explanation and a real 16:9 in-game screenshot captured from Sandbox (960×540 compressed .webp or .jpg, ≤ 150 KB each; optional clean callout arrows/rings; do not use AI-generated illustrations for gameplay mechanics) under `packages/web/public/images/<id>/`. Include a fast headless 3-bot simulation in `server.test.ts` (random bot for crashes/dead ends, greedy bot for exploits, careful bot for winnability), then run: pnpm lint && pnpm test && pnpm build — and report any errors fixed.
12. Follow the Performance Guardrails (Section 5, Rule 11): never call `emitFrame` inside `onPlayerAction` when a `startLoop` runs, snapshot `const { players } = ctx` once per tick, use advancing cursors for chronological arrays, use `useThrottledFrame` from `../../sdk/client-types` (immediate `onFrame` ref update + 250 ms throttled React HUD state), cache static Canvas backdrops offscreen, batch grid/tile strokes, avoid per-entity `ctx.shadowBlur`, hoist `Intl.Collator`, pass padded `cullBounds` on zoomed `PlayerView` cameras, cap crowded `HostView` avatar draws with a `+{N}` badge, and never hand-roll dual `onPointerMove` + `window` drag listeners.
13. After the initial build passes tests, keep `devOnly: true` and run the Post-Build Blind Polish Loop from Section 6 (up to 3 Review -> Fix -> Verify cycles with fresh blind subagents on real Sandbox screenshots, followed by a final blind re-score) so the game is polished in `/manager/sandbox`. Never flip `devOnly: false` unless the user asks to graduate it.
````
