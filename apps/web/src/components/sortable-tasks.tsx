import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { TaskRow } from "@muni/shared";
import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { save } from "../lists/save";
import { keyBetween, updateTask } from "../store/changes";
import { announce } from "./announcer";
import { Icon } from "./icon";
import { TaskItem } from "./task-item";

/**
 * The sort key that puts `tasks[from]` at place `to` (0-based), between its new neighbours. No other
 * task changes (FR-017, research R7).
 */
export function keyForMove(tasks: TaskRow[], from: number, to: number): string {
  const others = tasks.filter((_, index) => index !== from);
  return keyBetween(others[to - 1], others[to]);
}

/** Moves a task to place `to` and says the new place (FR-043). */
async function moveTask(
  tasks: TaskRow[],
  from: number,
  to: number,
  say: (place: number, total: number) => string,
) {
  if (to < 0 || to >= tasks.length || to === from) return;
  const task = tasks[from]!;
  const result = await save(updateTask(task.id, { sortKey: keyForMove(tasks, from, to) }));
  if (result.saved) announce(say(to + 1, tasks.length));
}

function SortableTask({
  task,
  index,
  tasks,
  inMyDay,
}: {
  task: TaskRow;
  index: number;
  tasks: TaskRow[];
  inMyDay: boolean;
}) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });
  const style: CSSProperties = {
    transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined,
    transition,
  };
  const say = (place: number, total: number) => t("task.moved", { place, total });
  return (
    <li ref={setNodeRef} style={style} data-dragging={isDragging || undefined}>
      <TaskItem
        task={task}
        inMyDay={inMyDay}
        moves={{
          place: index + 1,
          total: tasks.length,
          move: (direction) =>
            void moveTask(tasks, index, direction === "up" ? index - 1 : index + 1, say),
        }}
        dragHandle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="icon-button drag-handle"
            {...attributes}
            {...listeners}
            aria-label={t("task.dragHandle", { title: task.title })}
          >
            <Icon name="reOrderDotsVertical" />
          </button>
        }
      />
    </li>
  );
}

/**
 * The incomplete tasks. In a manually sorted list they can be dragged by the handle, with a mouse,
 * by touch after a short press, or with the keyboard, and moved with "Move up" and "Move down" in
 * each task's menu (TA-05, FR-017, research R13). Sorted otherwise, they cannot be moved (FR-019).
 *
 * While a drag lasts, the order from its start is kept, so a change from another member does not
 * move rows under the user's finger; the newest order applies on drop (feature 4 FR-028, R10).
 */
export function TaskList({
  tasks: latest,
  manual,
  myDay,
}: {
  tasks: TaskRow[];
  manual: boolean;
  /** The tasks in today's My Day, read once by the page (feature 5 research R6). */
  myDay?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const byId = new Map(latest.map((task) => [task.id, task]));
  const tasks = dragOrder
    ? dragOrder.flatMap((id) => {
        const task = byId.get(id);
        return task ? [task] : [];
      })
    : latest;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (!manual) {
    return (
      <ul className="tasks" aria-label={t("list.tasks")}>
        {tasks.map((task) => (
          <li key={task.id}>
            <TaskItem task={task} inMyDay={myDay?.has(task.id) ?? false} />
          </li>
        ))}
      </ul>
    );
  }

  const indexOf = (id: UniqueIdentifier) => tasks.findIndex((task) => task.id === id);
  const titleOf = (id: UniqueIdentifier) => tasks[indexOf(id)]?.title ?? "";
  const total = tasks.length;
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t("dnd.dragStart", { title: titleOf(active.id), place: indexOf(active.id) + 1, total }),
    onDragOver: ({ active, over }) =>
      over
        ? t("dnd.dragOver", { title: titleOf(active.id), place: indexOf(over.id) + 1, total })
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t("dnd.dragEnd", { title: titleOf(active.id), place: indexOf(over.id) + 1, total })
        : undefined,
    onDragCancel: ({ active }) => t("dnd.dragCancel", { title: titleOf(active.id) }),
  };

  const onDragStart = (_event: DragStartEvent) => setDragOrder(latest.map((task) => task.id));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragOrder(null);
    if (!over) return;
    // Against the newest order: the dropped task goes where the task it was dropped on now is.
    const from = latest.findIndex((task) => task.id === active.id);
    const to = latest.findIndex((task) => task.id === over.id);
    if (from < 0 || to < 0 || from === to) return;
    const task = latest[from]!;
    void save(updateTask(task.id, { sortKey: keyForMove(latest, from, to) }));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragOrder(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t("dnd.instructions") },
      }}
    >
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <ul className="tasks" aria-label={t("list.tasks")}>
          {tasks.map((task, index) => (
            <SortableTask
              key={task.id}
              task={task}
              index={index}
              tasks={tasks}
              inMyDay={myDay?.has(task.id) ?? false}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}
