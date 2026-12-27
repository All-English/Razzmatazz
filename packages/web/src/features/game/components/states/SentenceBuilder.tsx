import {
  EVENTS,
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  PRACTICE_MODE_TIME,
  QUESTION_TYPES,
} from "@razzia/common/constants"
import type { QuestionMediaType } from "@razzia/common/types/game"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import QuestionMedia from "@razzia/web/components/QuestionMedia"
import ChoiceQuestionView, {
  RaceProgressHeader,
} from "@razzia/web/features/game/components/states/ChoiceQuestionView"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { SFX } from "@razzia/web/features/game/utils/constants"
import clsx from "clsx"
import { RotateCcw } from "lucide-react"
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

interface Props {
  data: CommonStatusDataMap["BUILD_SENTENCE"]
  manager?: boolean
}

interface ChunkItem {
  text: string
  originalIndex: number
}

interface DragState {
  id: number
  pointerId: number
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  width: number
  height: number
  touchLift: number
  sourceEl: HTMLButtonElement
  active: boolean
  dropIndex: number | null
  ghost: HTMLElement | null
}

interface DropSlot {
  insertIndex: number
  x: number
  top: number
  height: number
}

interface PendingFlip {
  prevRects: Map<number, DOMRect>
  oldHeight: number
  droppedId: number
}

// Colors used in versus mode for the word bank (WCAG AA contrast with white text)
const COMPETITIVE_CHUNK_COLORS = [
  "bg-[#B45309]",
  "bg-[#0369A1]",
  "bg-[#0F766E]",
  "bg-[#BE185D]",
  "bg-[#7E22CE]",
  "bg-[#B91C1C]",
  "bg-[#15803D]",
  "bg-[#A16207]",
]

const DISABLED_MUSIC_MEDIA: QuestionMediaType[] = [
  MEDIA_TYPES.AUDIO,
  MEDIA_TYPES.VIDEO,
]

const SentenceBuilderInner = ({
  data: {
    prompt,
    scrambledChunks = [],
    media,
    time,
    totalPlayer,
    questionIndex,
    correctChunks = [],
    easyMode,
    sprintMode,
    raceMode,
    raceProgress,
    raceGoal,
    raceRank,
    raceTotalPlayers,
    racePenaltyMode,
    raceRound,
    raceCardId,
  },
  manager,
}: Props) => {
  const { socket } = useSocket()
  const { player, gameId } = usePlayerStore()
  const { t } = useTranslation()

  const isRaceMode = Boolean(raceMode)
  const isPracticeMode = !isRaceMode && time === PRACTICE_MODE_TIME
  const isSprintMode = !isRaceMode && Boolean(sprintMode)
  const isSelfPacedRetry = !isRaceMode && (isPracticeMode || isSprintMode)
  const allowRetryStyle = isSelfPacedRetry || (!isRaceMode && Boolean(easyMode))

  const [cooldown, setCooldown] = useState(time)
  const [totalAnswer, setTotalAnswer] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  const [isShaking, setIsShaking] = useState(false)
  const [showWrongFeedback, setShowWrongFeedback] = useState(false)
  const [wrongFeedbackMsg, setWrongFeedbackMsg] = useState("")
  const wrongFeedbackRef = useRef(false)
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    wrongFeedbackRef.current = showWrongFeedback
  }, [showWrongFeedback])

  const clearResetTimer = useCallback(() => {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }
  }, [])

  useEffect(() => clearResetTimer, [clearResetTimer])

  // Static list of all chunks for the word bank
  const allChunks: ChunkItem[] = scrambledChunks.map((text, i) => ({
    text,
    originalIndex: i,
  }))
  // Chunks placed in the answer bar (in order)
  const [barChunks, setBarChunks] = useState<ChunkItem[]>([])
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [draggingId, setDraggingId] = useState<number | null>(null)

  const chunkWrapRef = useRef<HTMLDivElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const dropCursorRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const pendingFlipRef = useRef<PendingFlip | null>(null)
  const flipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flipRafRef = useRef<number | null>(null)
  const movedFlipNodesRef = useRef<HTMLButtonElement[]>([])

  // Ref to always have the latest barChunks in async callbacks (avoids stale closure)
  const barChunksRef = useRef(barChunks)
  useEffect(() => {
    barChunksRef.current = barChunks
  }, [barChunks])

  const hideDropCursor = useCallback(() => {
    dropCursorRef.current?.classList.add("hidden")
  }, [])

  const removeGhost = useCallback(() => {
    if (dragRef.current?.ghost) {
      dragRef.current.ghost.remove()
      dragRef.current.ghost = null
    }
  }, [])

  const clearFlipTimer = useCallback((resetHeight = true) => {
    if (flipRafRef.current !== null) {
      cancelAnimationFrame(flipRafRef.current)
      flipRafRef.current = null
    }

    if (flipTimerRef.current !== null) {
      clearTimeout(flipTimerRef.current)
      flipTimerRef.current = null
    }

    for (const node of movedFlipNodesRef.current) {
      node.style.transition = ""
      node.style.transform = ""
    }

    movedFlipNodesRef.current = []

    if (resetHeight && boxRef.current) {
      boxRef.current.style.minHeight = ""
      boxRef.current.style.height = ""
      boxRef.current.style.transition = ""
    }
  }, [])

  useEffect(
    () => () => {
      clearFlipTimer(true)
      hideDropCursor()
      removeGhost()
      dragRef.current = null
    },
    [clearFlipTimer, hideDropCursor, removeGhost],
  )

  useLayoutEffect(() => {
    const pending = pendingFlipRef.current

    if (!pending) {
      return
    }

    pendingFlipRef.current = null

    const boxEl = boxRef.current

    if (!boxEl) {
      return
    }

    boxEl.style.minHeight = ""
    boxEl.style.height = ""
    boxEl.style.transition = ""

    const newHeight = boxEl.offsetHeight
    const heightChanged = Math.abs(pending.oldHeight - newHeight) > 1
    const moved: Array<{
      btn: HTMLButtonElement
      dx: number
      dy: number
      isDropped: boolean
    }> = []

    boxEl.querySelectorAll<HTMLButtonElement>(".chunk-tile").forEach((btn) => {
      const id = Number(btn.dataset.chunkId)
      const oldRect = pending.prevRects.get(id)

      if (!oldRect) {
        return
      }

      const newRect = btn.getBoundingClientRect()
      const dx =
        oldRect.left + oldRect.width / 2 - (newRect.left + newRect.width / 2)
      const dy =
        oldRect.top + oldRect.height / 2 - (newRect.top + newRect.height / 2)

      if (Math.hypot(dx, dy) > 1 || id === pending.droppedId) {
        moved.push({ btn, dx, dy, isDropped: id === pending.droppedId })
      }
    })

    if (moved.length === 0 && !heightChanged) {
      return
    }

    movedFlipNodesRef.current = moved.map((m) => m.btn)

    moved.forEach(({ btn, dx, dy, isDropped }) => {
      btn.style.transition = "none"
      btn.style.transform = isDropped
        ? `translate(${dx}px, ${dy}px) scale(1.04)`
        : `translate(${dx}px, ${dy}px)`
    })

    if (heightChanged) {
      boxEl.style.transition = "none"
      boxEl.style.height = `${pending.oldHeight}px`
    }

    void boxEl.offsetHeight

    flipRafRef.current = requestAnimationFrame(() => {
      flipRafRef.current = null
      moved.forEach(({ btn }) => {
        btn.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)"
        btn.style.transform = "translate(0, 0) scale(1)"
      })

      if (heightChanged) {
        boxEl.style.transition = "height 240ms cubic-bezier(0.22, 1, 0.36, 1)"
        boxEl.style.height = `${newHeight}px`
      }
    })

    flipTimerRef.current = setTimeout(() => {
      moved.forEach(({ btn }) => {
        btn.style.transition = ""
        btn.style.transform = ""
      })
      movedFlipNodesRef.current = []

      if (boxRef.current) {
        boxRef.current.style.height = ""
        boxRef.current.style.transition = ""
        boxRef.current.style.minHeight = ""
      }

      flipTimerRef.current = null
    }, 260)
  }, [barChunks])

  const syncHowlerOnLoad = () => {
    useAudioStore.getState().syncHowler()
  }

  const [sfxPop] = useSound(SFX.ANSWERS.SOUND, {
    volume: 0.1,
    onload: syncHowlerOnLoad,
  })
  const [sfxCorrect] = useSound(SFX.RESULTS_SOUND, {
    volume: 0.2,
    onload: syncHowlerOnLoad,
  })
  const [playMusic, { stop: stopMusic }] = useSound(SFX.ANSWERS.MUSIC, {
    volume: 0.2,
    interrupt: true,
    loop: true,
    onload: syncHowlerOnLoad,
  })

  useEffect(() => {
    if (!manager) {
      return
    }

    if (DISABLED_MUSIC_MEDIA.includes(media?.type)) {
      return
    }

    playMusic()
  }, [playMusic, manager, media?.type])

  const stopMusicRef = useRef(stopMusic)
  useEffect(() => {
    stopMusicRef.current = stopMusic
  }, [stopMusic])

  useEffect(
    () => () => {
      stopMusicRef.current()
    },
    [],
  )

  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    setCooldown(sec)
  })

  useEvent(EVENTS.GAME.PLAYER_ANSWER, (count) => {
    setTotalAnswer(count)

    if (manager) {
      sfxPop()
    }
  })

  const triggerWrongFeedback = useCallback(() => {
    wrongFeedbackRef.current = true

    const list: unknown = t("game:wrongMessages", {
      returnObjects: true,
    })

    if (Array.isArray(list) && list.length > 0) {
      const idx = Math.floor(Math.random() * list.length)
      const picked: unknown = list[idx]

      if (typeof picked === "string") {
        setWrongFeedbackMsg(picked)
      } else {
        setWrongFeedbackMsg(t("game:practiceTryAgain"))
      }
    } else {
      setWrongFeedbackMsg(t("game:practiceTryAgain"))
    }

    setSelectedIndex(null)
    setDraggingId(null)
    hideDropCursor()
    removeGhost()
    dragRef.current = null
    setShowWrongFeedback(true)
    setIsShaking(true)

    if (
      typeof window !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(200)
    }

    clearResetTimer()
    resetTimerRef.current = setTimeout(
      () => {
        resetTimerRef.current = null
        wrongFeedbackRef.current = false
        // Keep the player's current order so they can fix just the misplaced chunks
        setShowWrongFeedback(false)
        setIsShaking(false)
        setSubmitted(false)
      },
      isSprintMode ? 1500 : 3000,
    )
  }, [t, clearResetTimer, hideDropCursor, removeGhost, isSprintMode])

  // Practice & sprint mode: wrong answer — flash red for mismatches, keep current order
  useEvent(EVENTS.GAME.PRACTICE_WRONG, () => {
    if (isRaceMode || wrongFeedbackRef.current) {
      return
    }

    triggerWrongFeedback()
  })

  // Move chunk from bank → bar
  const moveToBar = useCallback(
    (chunk: ChunkItem) => {
      if (submitted) {
        return
      }

      setSelectedIndex(null)
      sfxPop()
      setBarChunks((prev) => [...prev, chunk])
    },
    [submitted, sfxPop],
  )

  const handleClearBar = useCallback(() => {
    if (submitted || barChunksRef.current.length === 0) {
      return
    }

    clearFlipTimer(true)
    hideDropCursor()
    removeGhost()
    dragRef.current = null
    setDraggingId(null)
    setSelectedIndex(null)
    setBarChunks([])
    sfxPop()
  }, [submitted, clearFlipTimer, hideDropCursor, removeGhost, sfxPop])

  const createGhost = useCallback(
    ({
      sourceEl,
      clientX,
      clientY,
      offsetX,
      offsetY,
      touchLift,
    }: {
      sourceEl: HTMLButtonElement
      clientX: number
      clientY: number
      offsetX: number
      offsetY: number
      touchLift: number
    }) => {
      const rect = sourceEl.getBoundingClientRect()
      const ghost = sourceEl.cloneNode(true) as HTMLElement
      ghost.style.position = "fixed"
      ghost.style.left = "0px"
      ghost.style.top = "0px"
      ghost.style.width = `${rect.width}px`
      ghost.style.height = `${rect.height}px`
      ghost.style.pointerEvents = "none"
      ghost.style.zIndex = "9999"
      ghost.style.opacity = "0.96"
      ghost.style.transform = `translate(${clientX - offsetX}px, ${clientY - offsetY - touchLift}px) scale(1.06)`
      ghost.style.filter = "drop-shadow(0 12px 20px rgba(0,0,0,0.45))"
      ghost.style.boxShadow = "none"
      ghost.style.transition = "none"
      document.body.appendChild(ghost)

      return ghost
    },
    [],
  )

  const computeDropSlot = useCallback(
    (visualX: number, visualY: number): DropSlot | null => {
      const boxEl = boxRef.current

      if (!boxEl) {
        return null
      }

      const buttons = Array.from(
        boxEl.querySelectorAll<HTMLButtonElement>(".chunk-tile"),
      )

      if (buttons.length === 0) {
        return null
      }

      const br = boxEl.getBoundingClientRect()

      if (
        visualX < br.left - 48 ||
        visualX > br.right + 48 ||
        visualY < br.top - 48 ||
        visualY > br.bottom + 48
      ) {
        return null
      }

      const rows: Array<{
        items: Array<{ index: number; rect: DOMRect }>
        top: number
        bottom: number
        centerY: number
      }> = []

      buttons.forEach((btn, index) => {
        const rect = btn.getBoundingClientRect()
        let row = rows.find(
          (r) => Math.abs(rect.top - r.top) < rect.height * 0.5,
        )

        if (!row) {
          row = {
            items: [],
            top: rect.top,
            bottom: rect.bottom,
            centerY: rect.top + rect.height / 2,
          }
          rows.push(row)
        }

        row.items.push({ index, rect })
        row.top = Math.min(row.top, rect.top)
        row.bottom = Math.max(row.bottom, rect.bottom)
        row.centerY = (row.top + row.bottom) / 2
      })

      let [targetRow] = rows
      let bestRowDist = Math.abs(visualY - targetRow.centerY)

      for (let i = 1; i < rows.length; i += 1) {
        const d = Math.abs(visualY - rows[i].centerY)

        if (d < bestRowDist) {
          bestRowDist = d
          targetRow = rows[i]
        }
      }

      targetRow.items.sort((a, b) => a.rect.left - b.rect.left)
      const [first] = targetRow.items
      const last = targetRow.items[targetRow.items.length - 1]
      const height = targetRow.bottom - targetRow.top

      if (visualX < first.rect.left + first.rect.width / 2) {
        return {
          insertIndex: first.index,
          x: first.rect.left - 5,
          top: targetRow.top,
          height,
        }
      }

      if (visualX >= last.rect.left + last.rect.width / 2) {
        return {
          insertIndex: last.index + 1,
          x: last.rect.right + 5,
          top: targetRow.top,
          height,
        }
      }

      for (let i = 0; i < targetRow.items.length - 1; i += 1) {
        const a = targetRow.items[i]
        const b = targetRow.items[i + 1]

        if (visualX < b.rect.left + b.rect.width / 2) {
          return {
            insertIndex: b.index,
            x: (a.rect.right + b.rect.left) / 2,
            top: targetRow.top,
            height,
          }
        }
      }

      return {
        insertIndex: last.index + 1,
        x: last.rect.right + 5,
        top: targetRow.top,
        height,
      }
    },
    [],
  )

  const updateDropCursor = useCallback(
    (slot: DropSlot | null, curIdx: number) => {
      const cursorEl = dropCursorRef.current
      const wrapEl = chunkWrapRef.current

      if (
        !cursorEl ||
        !wrapEl ||
        !slot ||
        slot.insertIndex === curIdx ||
        slot.insertIndex === curIdx + 1
      ) {
        hideDropCursor()

        return
      }

      const wr = wrapEl.getBoundingClientRect()
      const left = Math.min(Math.max(slot.x - wr.left - 2, 4), wr.width - 8)
      const top = slot.top - wr.top + 2
      const height = Math.max(28, slot.height - 4)
      cursorEl.style.left = `${left}px`
      cursorEl.style.top = `${top}px`
      cursorEl.style.height = `${height}px`
      cursorEl.classList.remove("hidden")
    },
    [hideDropCursor],
  )

  const handleBarPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (submitted) {
        return
      }

      const target = e.target as HTMLElement | null
      const tile = target?.closest<HTMLButtonElement>(".chunk-tile")

      if (!tile) {
        return
      }

      clearFlipTimer(true)
      const id = Number(tile.dataset.chunkId)
      const rect = tile.getBoundingClientRect()
      const isGrip =
        Boolean(target?.closest("[data-grip]")) ||
        e.clientY - rect.top > rect.height * 0.55
      let touchLift = 0

      if (e.pointerType === "touch") {
        touchLift = isGrip ? 8 : 38
      }

      dragRef.current = {
        id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        touchLift,
        sourceEl: tile,
        active: false,
        dropIndex: null,
        ghost: null,
      }

      try {
        boxRef.current?.setPointerCapture(e.pointerId)
      } catch {
        // Ignore browsers that reject capture on synthetic pointers
      }

      e.preventDefault()
    },
    [submitted, clearFlipTimer],
  )

  const handleBarPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current

      if (!drag || e.pointerId !== drag.pointerId) {
        return
      }

      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY)

      if (!drag.active && dist > 6) {
        drag.active = true
        setSelectedIndex(null)
        setDraggingId(drag.id)

        if (boxRef.current) {
          boxRef.current.style.minHeight = `${boxRef.current.offsetHeight}px`
        }

        drag.ghost = createGhost({
          sourceEl: drag.sourceEl,
          clientX: e.clientX,
          clientY: e.clientY,
          offsetX: drag.offsetX,
          offsetY: drag.offsetY,
          touchLift: drag.touchLift,
        })
      }

      if (!drag.active) {
        return
      }

      if (drag.ghost) {
        drag.ghost.style.transform = `translate(${e.clientX - drag.offsetX}px, ${e.clientY - drag.offsetY - drag.touchLift}px) scale(1.06)`
      }

      const visualX = e.clientX - drag.offsetX + drag.width / 2
      const visualY =
        e.clientY - drag.offsetY - drag.touchLift + drag.height / 2
      const slot = computeDropSlot(visualX, visualY)
      drag.dropIndex = slot ? slot.insertIndex : null
      const curIdx = barChunksRef.current.findIndex(
        (c) => c.originalIndex === drag.id,
      )
      updateDropCursor(slot, curIdx)
    },
    [computeDropSlot, createGhost, updateDropCursor],
  )

  const finishBarPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const drag = dragRef.current

      if (!drag || e.pointerId !== drag.pointerId) {
        return
      }

      dragRef.current = null
      hideDropCursor()
      const ghostRect = drag.ghost ? drag.ghost.getBoundingClientRect() : null
      drag.ghost?.remove()
      setDraggingId(null)

      try {
        boxRef.current?.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore capture release errors
      }

      const boxEl = boxRef.current

      if (drag.active) {
        if (!cancelled && drag.dropIndex !== null && boxEl) {
          const list = barChunksRef.current
          const curIdx = list.findIndex((c) => c.originalIndex === drag.id)
          const dest =
            drag.dropIndex > curIdx ? drag.dropIndex - 1 : drag.dropIndex

          if (curIdx !== -1 && dest !== curIdx) {
            const oldHeight = boxEl.offsetHeight
            const prevRects = new Map<number, DOMRect>()
            boxEl
              .querySelectorAll<HTMLButtonElement>(".chunk-tile")
              .forEach((btn) => {
                prevRects.set(
                  Number(btn.dataset.chunkId),
                  btn.getBoundingClientRect(),
                )
              })

            if (ghostRect) {
              prevRects.set(drag.id, ghostRect)
            }

            const next = [...list]
            const [item] = next.splice(curIdx, 1)
            next.splice(dest, 0, item)
            pendingFlipRef.current = {
              prevRects,
              oldHeight,
              droppedId: drag.id,
            }
            setBarChunks(next)
            sfxPop()

            return
          }
        }

        if (boxEl) {
          boxEl.style.minHeight = ""
          boxEl.style.height = ""
        }

        return
      }

      if (boxEl) {
        boxEl.style.minHeight = ""
        boxEl.style.height = ""
      }

      if (cancelled || submitted) {
        return
      }

      // Tap-to-move-and-shift (no swap, no removal to bank)
      if (selectedIndex === null) {
        setSelectedIndex(drag.id)

        return
      }

      if (selectedIndex === drag.id) {
        setSelectedIndex(null)

        return
      }

      const list = barChunksRef.current
      const idxA = list.findIndex((c) => c.originalIndex === selectedIndex)
      const idxB = list.findIndex((c) => c.originalIndex === drag.id)

      if (idxA !== -1 && idxB !== -1 && idxA !== idxB && boxEl) {
        const oldHeight = boxEl.offsetHeight
        const prevRects = new Map<number, DOMRect>()
        boxEl
          .querySelectorAll<HTMLButtonElement>(".chunk-tile")
          .forEach((btn) => {
            prevRects.set(
              Number(btn.dataset.chunkId),
              btn.getBoundingClientRect(),
            )
          })
        const next = [...list]
        const [item] = next.splice(idxA, 1)
        next.splice(idxB, 0, item)
        pendingFlipRef.current = {
          prevRects,
          oldHeight,
          droppedId: item.originalIndex,
        }
        setSelectedIndex(null)
        setBarChunks(next)
        sfxPop()

        return
      }

      setSelectedIndex(null)
    },
    [hideDropCursor, submitted, selectedIndex, sfxPop],
  )

  const handleChunkKeyDown = useCallback(
    (chunkId: number, currentIndex: number) =>
      (e: ReactKeyboardEvent<HTMLButtonElement>) => {
        if (submitted) {
          return
        }

        if (e.key === "Escape") {
          if (selectedIndex !== null) {
            e.preventDefault()
            setSelectedIndex(null)
          }

          return
        }

        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault()
          const list = barChunksRef.current
          const targetIndex =
            e.key === "ArrowLeft" ? currentIndex - 1 : currentIndex + 1

          if (targetIndex < 0 || targetIndex >= list.length) {
            return
          }

          const next = [...list]
          const [moved] = next.splice(currentIndex, 1)
          next.splice(targetIndex, 0, moved)
          setSelectedIndex(null)
          setBarChunks(next)
          sfxPop()
          requestAnimationFrame(() => {
            boxRef.current
              ?.querySelector<HTMLButtonElement>(`[data-chunk-id="${chunkId}"]`)
              ?.focus()
          })

          return
        }

        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()

          if (selectedIndex === null) {
            setSelectedIndex(chunkId)

            return
          }

          if (selectedIndex === chunkId) {
            setSelectedIndex(null)

            return
          }

          const list = barChunksRef.current
          const idxA = list.findIndex((c) => c.originalIndex === selectedIndex)
          const idxB = list.findIndex((c) => c.originalIndex === chunkId)

          if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
            const next = [...list]
            const [item] = next.splice(idxA, 1)
            next.splice(idxB, 0, item)
            setSelectedIndex(null)
            setBarChunks(next)
            sfxPop()

            return
          }

          setSelectedIndex(null)
        }
      },
    [submitted, selectedIndex, sfxPop],
  )

  // Build the sentence from bar chunks and submit
  const handleSubmit = useCallback(() => {
    if (
      !player ||
      !gameId ||
      barChunks.length !== scrambledChunks.length ||
      submitted
    ) {
      return
    }

    const sentence = barChunks.map((c) => c.text).join(" ")
    const chunks = barChunks.map((c) => c.text)

    const isCorrect =
      correctChunks.length > 0
        ? JSON.stringify(chunks) === JSON.stringify(correctChunks)
        : false

    if (allowRetryStyle) {
      if (isCorrect) {
        if (isSelfPacedRetry) {
          sfxCorrect()
        }
      } else {
        // Wrong answer: trigger feedback and vibration instantly under the user gesture
        triggerWrongFeedback()
      }
    }

    if (isRaceMode) {
      socket.emit(EVENTS.RACE.SUBMIT, {
        gameId,
        data: {
          questionIndex,
          ...(raceCardId !== undefined ? { cardId: raceCardId } : {}),
          submittedSentence: sentence,
          submittedChunks: chunks,
        },
      })
    } else if (isSprintMode) {
      socket.emit(EVENTS.SPRINT.SUBMIT, {
        gameId,
        data: {
          questionIndex,
          submittedSentence: sentence,
          submittedChunks: chunks,
        },
      })
    } else if (isPracticeMode) {
      socket.emit(EVENTS.PLAYER.PRACTICE_SUBMIT, {
        gameId,
        data: {
          questionIndex,
          submittedSentence: sentence,
          submittedChunks: chunks,
        },
      })
    } else {
      socket.emit(EVENTS.PLAYER.SUBMIT_SENTENCE, {
        gameId,
        data: { submittedSentence: sentence, submittedChunks: chunks },
      })
    }

    setSelectedIndex(null)
    setDraggingId(null)
    hideDropCursor()
    removeGhost()
    dragRef.current = null
    setSubmitted(true)
    sfxPop()
  }, [
    player,
    gameId,
    barChunks,
    submitted,
    socket,
    sfxPop,
    sfxCorrect,
    isRaceMode,
    raceCardId,
    isPracticeMode,
    isSprintMode,
    isSelfPacedRetry,
    allowRetryStyle,
    questionIndex,
    correctChunks,
    scrambledChunks.length,
    triggerWrongFeedback,
    hideDropCursor,
    removeGhost,
  ])

  const allPlaced = barChunks.length === scrambledChunks.length
  const showBank = !allPlaced
  const showSubmitArea = allPlaced
  const hasTimeLimit = time !== NO_TIME_LIMIT && time >= 0

  return (
    <div className="flex h-full flex-1 flex-col justify-between overflow-hidden">
      {/* Manager HUD at Top */}
      {manager && !isSelfPacedRetry && !isRaceMode && (
        <div className="mx-auto flex w-full max-w-5xl items-start justify-between gap-4 px-4 pt-6 md:gap-6 md:px-6 md:pt-8">
          {/* Timer */}
          <div className="flex min-w-0 flex-1 flex-col items-center rounded-2xl border border-white/10 bg-black/40 px-3 py-4 shadow-2xl backdrop-blur-xl transition-all md:min-w-[240px] md:rounded-3xl md:p-8">
            <span className="mb-1 text-xs font-black tracking-wider text-white/50 uppercase md:mb-2 md:text-xl md:tracking-[0.2em]">
              {t("game:hud.time")}
            </span>
            <span className="text-5xl leading-none font-black text-white tabular-nums drop-shadow-md md:text-8xl">
              {hasTimeLimit ? cooldown : "∞"}
            </span>
          </div>

          {/* Submissions */}
          <div className="flex min-w-0 flex-1 flex-col items-center rounded-2xl border border-white/10 bg-black/40 px-3 py-4 shadow-2xl backdrop-blur-xl transition-all md:min-w-[240px] md:rounded-3xl md:p-8">
            <span className="mb-1 text-xs font-black tracking-wider text-white/50 uppercase md:mb-2 md:text-xl md:tracking-[0.2em]">
              {t("game:hud.answers")}
            </span>
            <div className="flex items-baseline gap-1 md:gap-3">
              <span className="text-5xl leading-none font-black text-white tabular-nums drop-shadow-md md:text-8xl">
                {totalAnswer}
              </span>
              <span className="text-xl font-black tracking-tight text-white/30 md:text-4xl">
                / {totalPlayer}
              </span>
            </div>
          </div>
        </div>
      )}

      <div
        className={clsx(
          "mx-auto inline-flex h-full w-full max-w-7xl flex-1 flex-col items-center justify-center px-4",
          isRaceMode ? "gap-4 py-4" : "gap-8 py-6",
        )}
      >
        {isRaceMode && !manager && raceGoal !== undefined && (
          <RaceProgressHeader
            progress={raceProgress ?? 0}
            goal={raceGoal}
            rank={raceRank}
            totalPlayers={raceTotalPlayers}
            penaltyMode={racePenaltyMode}
            round={raceRound}
          />
        )}

        {isSprintMode && (
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-500/20 px-4 py-1 text-xs font-black tracking-widest text-amber-200 uppercase shadow-md backdrop-blur-md">
            <span aria-hidden="true">⚡</span>
            <span>{t("game:sprint.badge", "Sprint Mode")}</span>
          </div>
        )}

        {/* Prompt Card */}
        <div className="flex w-full max-w-3xl flex-col items-center justify-center rounded-[2rem] border border-white/15 bg-black/40 px-6 py-5 shadow-xl backdrop-blur-md transition-all md:px-10 md:py-7">
          <h2 className="text-center text-3xl leading-tight font-black text-white drop-shadow-md md:text-4xl lg:text-5xl">
            {prompt}
          </h2>
        </div>

        <QuestionMedia media={media} alt={prompt} autoPlay={Boolean(manager)} />

        {/* Promoted Scrambled Chunks for Managers */}
        {manager && (
          <div className="w-full max-w-5xl">
            <div className="flex flex-wrap items-center justify-center gap-4 rounded-[2rem] border border-white/5 bg-black/20 p-8 shadow-inner backdrop-blur-md">
              {allChunks.map((chunk) => (
                <div
                  key={chunk.originalIndex}
                  className={clsx(
                    "rounded-2xl border-b-4 border-black/20 px-8 py-5 text-xl font-black text-white shadow-xl transition-all",
                    isSelfPacedRetry
                      ? "bg-[#0F766E]"
                      : COMPETITIVE_CHUNK_COLORS[
                          chunk.originalIndex % COMPETITIVE_CHUNK_COLORS.length
                        ],
                  )}
                >
                  {chunk.text}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Player Interactive Section */}
        {!manager && (
          <div className="flex w-full max-w-3xl flex-col gap-6">
            {/* Answer Bar - Hidden for Managers */}
            <div className="w-full">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-semibold tracking-wider text-white/70 uppercase">
                  {t("game:answerBar")}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  {selectedIndex !== null && !submitted && (
                    <span className="text-xs font-medium text-amber-300/90">
                      {t("game:tapToMoveHint")}
                    </span>
                  )}
                  {barChunks.length > 0 && !submitted && (
                    <button
                      type="button"
                      onClick={handleClearBar}
                      className="inline-flex items-center gap-1 rounded-md bg-black/40 px-2.5 py-1 text-xs font-semibold text-white shadow-sm ring-1 ring-white/20 backdrop-blur-sm transition hover:bg-black/55 active:scale-95"
                    >
                      <RotateCcw
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{t("game:clear")}</span>
                    </button>
                  )}
                </div>
              </div>

              <div ref={chunkWrapRef} className="relative">
                <div
                  ref={boxRef}
                  onPointerDown={handleBarPointerDown}
                  onPointerMove={handleBarPointerMove}
                  onPointerUp={(e) => finishBarPointer(e, false)}
                  onPointerCancel={(e) => finishBarPointer(e, true)}
                  className={clsx(
                    "flex min-h-[104px] flex-wrap content-start items-start justify-start gap-x-2.5 gap-y-3 rounded-2xl border-2 border-dashed border-white/40 bg-black/20 p-3 backdrop-blur-sm transition-colors",
                    isShaking && "animate-shake border-red-400",
                  )}
                >
                  {barChunks.length === 0 && (
                    <span className="text-sm text-white/40 italic">
                      {t("game:tapChunksHint")}
                    </span>
                  )}
                  {barChunks.map((chunk, i) => {
                    const isWrong =
                      showWrongFeedback && chunk.text !== correctChunks[i]
                    const isSelected = selectedIndex === chunk.originalIndex
                    const isDraggingThis = draggingId === chunk.originalIndex

                    let tileToneClass =
                      COMPETITIVE_CHUNK_COLORS[
                        chunk.originalIndex % COMPETITIVE_CHUNK_COLORS.length
                      ]

                    if (isDraggingThis) {
                      tileToneClass =
                        "border-2 border-dashed border-white/70 bg-transparent opacity-25 shadow-none"
                    } else if (allowRetryStyle) {
                      tileToneClass = isWrong ? "bg-red-600" : "bg-[#0F766E]"
                    }

                    return (
                      <button
                        key={chunk.originalIndex}
                        type="button"
                        data-chunk-id={chunk.originalIndex}
                        aria-pressed={isSelected}
                        disabled={submitted}
                        onKeyDown={handleChunkKeyDown(chunk.originalIndex, i)}
                        className={clsx(
                          "chunk-tile inline-flex flex-col overflow-hidden rounded-xl shadow-md transition-all duration-200 focus-visible:ring-4 focus-visible:ring-amber-300 focus-visible:outline-none",
                          submitted
                            ? "cursor-default opacity-85"
                            : "cursor-grab active:cursor-grabbing",
                          isSelected && "z-10 scale-105 ring-4 ring-amber-300",
                          isWrong && "scale-95",
                          tileToneClass,
                        )}
                      >
                        <span className="w-full px-3.5 pt-2 pb-1.5 text-center text-base font-bold text-white sm:px-4 sm:pt-2.5 sm:pb-2 sm:text-lg md:text-xl">
                          {chunk.text}
                        </span>
                        <span
                          data-grip="true"
                          className={clsx(
                            "flex w-full items-center justify-center border-t py-1.5",
                            isDraggingThis
                              ? "border-dashed border-white/40 bg-transparent"
                              : "border-white/15 bg-black/25",
                          )}
                        >
                          <span
                            className="h-1 w-8 rounded-full bg-white/60"
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div
                  ref={dropCursorRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute z-30 hidden w-1 rounded-full bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.95)] transition-all duration-75"
                >
                  <span className="absolute -top-1 -left-1 h-3 w-3 rounded-full bg-amber-300" />
                  <span className="absolute -bottom-1 -left-1 h-3 w-3 rounded-full bg-amber-300" />
                </div>
              </div>

              <p
                className={clsx(
                  "mt-2 min-h-[28px] text-center text-lg font-bold tracking-wide text-red-300 transition-all duration-300",
                  showWrongFeedback
                    ? "scale-100 opacity-100"
                    : "pointer-events-none scale-95 opacity-0 select-none",
                )}
              >
                {showWrongFeedback ? wrongFeedbackMsg : "\u00A0"}
              </p>
            </div>

            {/* Timer & answer count (hidden in practice, sprint, and race modes) */}
            {!isSelfPacedRetry && !isRaceMode && time < 9000 && (
              <div className="flex w-full justify-between gap-1 text-lg font-bold text-white">
                {hasTimeLimit ? (
                  <div className="flex flex-col items-center rounded-lg bg-black/40 px-4 text-lg font-bold">
                    <span className="translate-y-1 text-sm">
                      {t("game:hud.time")}
                    </span>
                    <span className="tabular-nums">{cooldown}</span>
                  </div>
                ) : (
                  <div />
                )}
                <div className="flex flex-col items-center rounded-lg bg-black/40 px-4 text-lg font-bold">
                  <span className="translate-y-1 text-sm">
                    {t("game:hud.answers")}
                  </span>
                  <span className="tabular-nums">
                    {totalAnswer}/{totalPlayer}
                  </span>
                </div>
              </div>
            )}

            {/* Word Bank ↔ Submit smooth CSS Grid accordion swap */}
            <div className="w-full">
              <div
                className={clsx("swap-accordion", showBank && "expanded")}
                inert={!showBank || undefined}
              >
                <div className="swap-accordion-inner">
                  <div className="w-full pb-1">
                    <p className="mb-2 text-sm font-semibold tracking-wider text-white/70 uppercase">
                      {t("game:wordBank")}
                    </p>
                    <div className="flex min-h-[60px] flex-wrap items-center justify-center gap-2 rounded-2xl bg-black/30 p-3 backdrop-blur-sm">
                      {allChunks.map((chunk) => {
                        const isUsed = barChunks.some(
                          (c) => c.originalIndex === chunk.originalIndex,
                        )
                        const isDisabled = submitted || isUsed

                        return (
                          <button
                            key={chunk.originalIndex}
                            type="button"
                            onClick={() => moveToBar(chunk)}
                            disabled={isDisabled}
                            className={clsx(
                              "rounded-xl px-4 py-3 text-base font-bold text-white shadow-md transition-all sm:text-lg md:text-xl",
                              !isDisabled && "hover:scale-105 active:scale-95",
                              isSelfPacedRetry
                                ? "bg-[#0F766E]"
                                : COMPETITIVE_CHUNK_COLORS[
                                    chunk.originalIndex %
                                      COMPETITIVE_CHUNK_COLORS.length
                                  ],
                              isDisabled &&
                                "cursor-not-allowed opacity-40 shadow-none grayscale",
                            )}
                          >
                            {chunk.text}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={clsx("swap-accordion", showSubmitArea && "expanded")}
                inert={!showSubmitArea || undefined}
              >
                <div className="swap-accordion-inner">
                  <div className="w-full pt-0.5">
                    {!submitted || allowRetryStyle || isRaceMode ? (
                      <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={!allPlaced || submitted}
                        className={clsx(
                          "w-full rounded-2xl px-6 py-4 text-lg font-bold shadow-lg transition-all duration-200",
                          showSubmitArea ? "scale-100" : "scale-95",
                          allPlaced && !submitted
                            ? "bg-primary text-slate-950 hover:bg-[#e68a00] active:scale-[0.98]"
                            : "cursor-not-allowed bg-gray-500 text-white opacity-60",
                        )}
                      >
                        {t("game:submit")}
                      </button>
                    ) : (
                      <div className="w-full rounded-2xl bg-white/20 px-6 py-4 text-center text-lg font-bold text-white backdrop-blur-sm">
                        {t("game:waitingForAnswers")}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const SentenceBuilder = (props: Props) => {
  const questionType = props.data.questionType ?? QUESTION_TYPES.SENTENCE
  const questionKey = `${questionType}-${props.data.questionIndex}-${props.data.raceCardId ?? "none"}-${props.data.prompt}`

  if (
    questionType === QUESTION_TYPES.SINGLE ||
    questionType === QUESTION_TYPES.MULTI
  ) {
    return <ChoiceQuestionView key={questionKey} {...props} />
  }

  return <SentenceBuilderInner key={questionKey} {...props} />
}

export default SentenceBuilder
