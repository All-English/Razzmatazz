import { isChoiceQuestion } from "@razzia/common/utils/questions"
import ChoiceAnswersEditor from "@razzia/web/features/quizz/components/QuestionEditor/ChoiceAnswersEditor"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import {
  autoGenerateChunks,
  isDerivationSuccessful,
  isValidChunksOrder,
} from "@razzia/web/features/quizz/utils/chunks"
import { AlertTriangle, Minus, Plus, Shuffle, Wand2, X } from "lucide-react"
import type { ChangeEvent } from "react"
import { useTranslation } from "react-i18next"

const CHUNK_COLORS = [
  "bg-[#E69F00]",
  "bg-[#56B4E9]",
  "bg-[#3DBFA0]",
  "bg-[#CC79A7]",
  "bg-[#9B59B6]",
  "bg-[#E74C3C]",
  "bg-[#2ECC71]",
  "bg-[#F39C12]",
]

const arraysEqual = (a: string[], b: string[]) =>
  a.length === b.length && a.every((val, idx) => val === b[idx])

const shuffleOnce = (items: string[]) => {
  const next = [...items]

  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = next[i]
    next[i] = next[j]
    next[j] = temp
  }

  return next
}

const isSameAsCorrectOrder = (
  candidate: string[],
  correctSentence: string,
  correctChunks: string[],
) => {
  if (
    correctChunks.length === candidate.length &&
    arraysEqual(candidate, correctChunks)
  ) {
    return true
  }

  if (
    correctSentence.trim() &&
    isValidChunksOrder(correctSentence, candidate)
  ) {
    return true
  }

  return false
}

const QuestionEditorAnswers = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation()

  if (isChoiceQuestion(currentQuestion)) {
    return <ChoiceAnswersEditor question={currentQuestion} />
  }

  const handleChangeCorrectSentence = (e: ChangeEvent<HTMLInputElement>) => {
    updateQuestion(currentIndex, { correctSentence: e.target.value })
  }

  const isMismatched =
    currentQuestion.correctSentence.trim() !== "" &&
    !isDerivationSuccessful(
      currentQuestion.correctSentence,
      currentQuestion.scrambledChunks,
    )

  const updateChunk = (index: number, value: string) => {
    const next = [...currentQuestion.scrambledChunks]
    next[index] = value
    updateQuestion(currentIndex, { scrambledChunks: next })
  }

  const addChunk = () => {
    updateQuestion(currentIndex, {
      scrambledChunks: [...currentQuestion.scrambledChunks, ""],
    })
  }

  const removeChunk = () => {
    if (currentQuestion.scrambledChunks.length <= 2) {
      return
    }

    updateQuestion(currentIndex, {
      scrambledChunks: currentQuestion.scrambledChunks.slice(0, -1),
    })
  }

  const removeChunkAt = (index: number) => {
    if (currentQuestion.scrambledChunks.length <= 2) {
      return
    }

    updateQuestion(currentIndex, {
      scrambledChunks: currentQuestion.scrambledChunks.filter(
        (_, i) => i !== index,
      ),
    })
  }

  const handleReshuffleChunks = () => {
    const chunks = currentQuestion.scrambledChunks

    if (chunks.length < 2 || new Set(chunks).size < 2) {
      return
    }

    const { correctSentence, correctChunks } = currentQuestion
    let fallbackCandidate: string[] | null = null

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const shuffled = shuffleOnce(chunks)

      if (!isSameAsCorrectOrder(shuffled, correctSentence, correctChunks)) {
        if (!arraysEqual(shuffled, chunks)) {
          updateQuestion(currentIndex, { scrambledChunks: shuffled })

          return
        }

        fallbackCandidate ??= shuffled
      }
    }

    if (!fallbackCandidate) {
      for (let i = 0; i < chunks.length; i += 1) {
        for (let j = i + 1; j < chunks.length; j += 1) {
          if (chunks[i] === chunks[j]) {
            continue
          }

          const swapped = [...chunks]
          swapped[i] = chunks[j]
          swapped[j] = chunks[i]

          if (!isSameAsCorrectOrder(swapped, correctSentence, correctChunks)) {
            fallbackCandidate = swapped

            break
          }
        }

        if (fallbackCandidate) {
          break
        }
      }
    }

    if (fallbackCandidate) {
      updateQuestion(currentIndex, { scrambledChunks: fallbackCandidate })
    }
  }

  const handleAutoGenerateChunks = () => {
    const generated = autoGenerateChunks(currentQuestion.correctSentence)

    if (generated.length > 0) {
      updateQuestion(currentIndex, { scrambledChunks: generated })
    }
  }

  const canRemoveChunk = currentQuestion.scrambledChunks.length > 2
  const canReshuffle =
    currentQuestion.scrambledChunks.length >= 2 &&
    new Set(currentQuestion.scrambledChunks).size >= 2

  const previewChunks = (() => {
    const usedIndices = new Set<number>()

    return currentQuestion.correctChunks
      .filter((c) => c.trim())
      .map((chunk, i) => {
        const matchIdx = currentQuestion.scrambledChunks.findIndex(
          (sc, idx) => sc === chunk && !usedIndices.has(idx),
        )

        if (matchIdx !== -1) {
          usedIndices.add(matchIdx)
        }

        const colorIndex = matchIdx !== -1 ? matchIdx : i

        return { chunk, colorIndex }
      })
  })()

  return (
    <div className="z-10 flex flex-col gap-4">
      {/* Correct Sentence */}
      <div>
        <label className="mb-1 block px-1 text-sm font-semibold text-white drop-shadow-md">
          {t("quizz:correctSentenceLabel")}
        </label>
        <div className="rounded-xl bg-emerald-500 shadow-sm">
          <input
            className="w-full bg-transparent p-4 text-lg font-semibold text-white placeholder-white/60 outline-none"
            placeholder={t("quizz:correctSentencePlaceholder")}
            value={currentQuestion.correctSentence}
            onChange={handleChangeCorrectSentence}
          />
        </div>
        {isMismatched && (
          <div className="mt-2 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/15 p-3 text-red-200 backdrop-blur-sm">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-400" />
            <p className="text-sm leading-relaxed font-medium">
              {t("quizz:mismatchWarning")}
            </p>
          </div>
        )}
      </div>

      {/* Chunks */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <label className="text-sm font-semibold text-white drop-shadow-md">
            {t("quizz:chunksLabel")} ({currentQuestion.scrambledChunks.length})
          </label>
          <div className="flex items-center gap-2">
            {currentQuestion.correctSentence.trim() && (
              <button
                type="button"
                onClick={handleAutoGenerateChunks}
                className="flex h-7 items-center justify-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-600 px-3 text-xs font-bold text-white shadow-sm transition-all hover:bg-indigo-700 active:scale-95"
              >
                <Wand2 className="size-3.5" />
                {t("quizz:autoGenerate")}
              </button>
            )}
            <button
              type="button"
              onClick={handleReshuffleChunks}
              disabled={!canReshuffle}
              title={t("quizz:reshuffle")}
              className="flex h-7 items-center justify-center gap-1 rounded-lg border border-white/25 bg-white/15 px-3 text-xs font-bold text-white shadow-sm backdrop-blur-xs transition-all hover:bg-white/25 active:scale-95 disabled:opacity-40"
            >
              <Shuffle className="size-3.5" />
              {t("quizz:reshuffle")}
            </button>
            <button
              type="button"
              onClick={removeChunk}
              disabled={!canRemoveChunk}
              className="flex size-7 items-center justify-center rounded-lg bg-gray-200 text-gray-600 hover:bg-gray-300 disabled:opacity-40"
            >
              <Minus className="size-4" />
            </button>
            <button
              type="button"
              onClick={addChunk}
              className="flex size-7 items-center justify-center rounded-lg bg-gray-200 text-gray-600 hover:bg-gray-300"
            >
              <Plus className="size-4" />
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap gap-2">
          {currentQuestion.scrambledChunks.map((chunk, i) => (
            <div
              key={i}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-3 ${CHUNK_COLORS[i % CHUNK_COLORS.length]}`}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-black/20 text-xs font-bold text-white">
                {i + 1}
              </span>
              <input
                className="w-32 bg-transparent font-semibold text-white placeholder-white/60 outline-none sm:w-40"
                placeholder={t("quizz:chunkPlaceholder")}
                value={chunk}
                onChange={(e) => updateChunk(i, e.target.value)}
              />
              <button
                type="button"
                onClick={() => removeChunkAt(i)}
                disabled={!canRemoveChunk}
                title={t("quizz:removeChunk")}
                aria-label={t("quizz:removeChunk")}
                className="flex size-6 shrink-0 items-center justify-center rounded-md bg-black/15 text-white/85 transition-colors hover:bg-black/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Preview */}
      {currentQuestion.scrambledChunks.some((c) => c.trim()) && (
        <div className="z-10 rounded-xl bg-white/10 p-3 backdrop-blur-sm">
          <p className="mb-1 text-xs font-semibold tracking-wider text-white/60 uppercase">
            {t("quizz:correctChunksLabel")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {isMismatched ? (
              <span className="text-sm text-red-200 italic">
                {t("quizz:previewMismatchPlaceholder")}
              </span>
            ) : (
              previewChunks.map(({ chunk, colorIndex }, i) => (
                <span
                  key={i}
                  className={`rounded-lg px-3 py-1 text-sm font-bold text-white transition-all duration-200 ${CHUNK_COLORS[colorIndex % CHUNK_COLORS.length]}`}
                >
                  {chunk}
                </span>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default QuestionEditorAnswers
