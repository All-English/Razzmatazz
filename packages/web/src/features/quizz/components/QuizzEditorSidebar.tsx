import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  restrictToFirstScrollableAncestor,
  restrictToVerticalAxis,
} from "@dnd-kit/modifiers"
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import Button from "@razzia/web/components/Button"
import QuizzEditorCard from "@razzia/web/features/quizz/components/QuizzEditorCard"
import {
  useQuizzEditor,
  type QuestionWithId,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import clsx from "clsx"
import { Plus } from "lucide-react"
import { memo, useCallback, useEffect, useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"

interface SortableItemProps {
  q: QuestionWithId
  index: number
  isActive: boolean
  canDelete: boolean
  validationError?: string
  registerItemEl: (_id: string, _el: HTMLDivElement | null) => void
  onSelect: (_index: number) => void
  onDelete: (_index: number) => void
  onDuplicate: (_index: number) => void
}

const SortableItem = memo(
  ({
    q,
    index,
    isActive,
    canDelete,
    validationError,
    registerItemEl,
    onSelect,
    onDelete,
    onDuplicate,
  }: SortableItemProps) => {
    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging,
    } = useSortable({ id: q.id })

    const handleRef = useCallback(
      (node: HTMLDivElement | null) => {
        setNodeRef(node)
        registerItemEl(q.id, node)
      },
      [setNodeRef, registerItemEl, q.id],
    )

    return (
      <div
        ref={handleRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        {...attributes}
        {...listeners}
        className={clsx(isDragging && "shadow-lg")}
      >
        <QuizzEditorCard
          question={q}
          index={index}
          isActive={isActive}
          canDelete={canDelete}
          validationError={validationError}
          onSelect={onSelect}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
        />
      </div>
    )
  },
)

SortableItem.displayName = "SortableItem"

const QuizzEditorSidebar = () => {
  const {
    questions,
    currentIndex,
    setCurrentIndex,
    scrollRequest,
    validationErrors,
    addQuestion,
    duplicateQuestion,
    removeQuestion,
    reorderQuestions,
  } = useQuizzEditor()
  const { t } = useTranslation()

  const isDragging = useRef(false)
  const itemElsRef = useRef<Map<string, HTMLDivElement>>(new Map())
  const questionsRef = useRef(questions)
  const questionIdsKey = questions.map((q) => q.id).join("\0")

  const questionIds = useMemo(
    () => (questionIdsKey ? questionIdsKey.split("\0") : []),
    [questionIdsKey],
  )

  useEffect(() => {
    questionsRef.current = questions
  }, [questions])

  const registerItemEl = useCallback(
    (id: string, el: HTMLDivElement | null) => {
      if (el) {
        itemElsRef.current.set(id, el)
      } else {
        itemElsRef.current.delete(id)
      }
    },
    [],
  )

  const scrollToken = scrollRequest?.token ?? 0

  useEffect(() => {
    const targetQuestion = questionsRef.current.at(currentIndex)

    if (!targetQuestion) {
      return
    }

    const el = itemElsRef.current.get(targetQuestion.id)
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [currentIndex, scrollToken])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  )

  const handleSlideClick = useCallback(
    (index: number) => {
      if (!isDragging.current) {
        setCurrentIndex(index)
      }
    },
    [setCurrentIndex],
  )

  const handleDelete = useCallback(
    (index: number) => {
      removeQuestion(index)
    },
    [removeQuestion],
  )

  const handleDuplicate = useCallback(
    (index: number) => {
      duplicateQuestion(index)
    },
    [duplicateQuestion],
  )

  const handleDragEnd = (event: DragEndEvent) => {
    isDragging.current = false
    const { active, over } = event

    if (!over || active.id === over.id) {
      return
    }

    const from = questions.findIndex((q) => q.id === active.id)
    const to = questions.findIndex((q) => q.id === over.id)

    if (from === -1 || to === -1) {
      return
    }

    reorderQuestions(from, to)
  }

  return (
    <aside className="z-10 m-3 flex w-72 shrink-0 flex-col gap-2 overflow-auto rounded-xl bg-white p-3 shadow-sm">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis, restrictToFirstScrollableAncestor]}
        onDragStart={() => {
          isDragging.current = true
        }}
        onDragCancel={() => {
          isDragging.current = false
        }}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={questionIds}
          strategy={verticalListSortingStrategy}
        >
          <div className="flex flex-col gap-2">
            {questions.map((q, index) => (
              <SortableItem
                key={q.id}
                q={q}
                index={index}
                isActive={currentIndex === index}
                canDelete={questions.length > 1}
                validationError={validationErrors[index]}
                registerItemEl={registerItemEl}
                onSelect={handleSlideClick}
                onDelete={handleDelete}
                onDuplicate={handleDuplicate}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <Button
        onClick={() => addQuestion()}
        className="mt-1 mb-8 flex items-center justify-center gap-1 bg-gray-200 text-base text-gray-600"
      >
        <Plus className="size-6" />
        {t("quizz:addQuestion")}
      </Button>
    </aside>
  )
}

export default QuizzEditorSidebar
