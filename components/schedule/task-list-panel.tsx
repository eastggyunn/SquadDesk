import type { KeyboardEvent } from "react";
import { Timer } from "lucide-react";
import type { Task } from "@/lib/types";
import { formatSprintRange, type DatedSprint } from "@/lib/sprint-utils";
import { getAvatarColor } from "@/lib/avatar-color";
import { StatusBadge } from "./status-badge";
import { HEADER_HEIGHT, ROW_HEIGHT, SPRINT_ROW_HEIGHT, type ScheduleRow } from "./gantt-utils";

interface TaskListPanelProps {
  rows: ScheduleRow[];
  /** 맨 위 스프린트 줄 — 간트의 스프린트 막대와 같은 순서·높이. */
  sprints: DatedSprint[];
  onSelectTask: (task: Task) => void;
  /** 막대가 없는(기간 미정) 작업 — 행에 '기간 미정'을 표시한다. */
  barlessTaskIds: Set<string>;
}

function describeSchedule(task: Task, isBarless: boolean, isInferred: boolean) {
  if (isBarless) return `${task.assignee.name} · 기간 미정`;
  if (isInferred) return `${task.assignee.name} · 스프린트 기간`;
  return task.assignee.name;
}

export function TaskListPanel({ rows, sprints, onSelectTask, barlessTaskIds }: TaskListPanelProps) {
  function handleRowKeyDown(event: KeyboardEvent<HTMLDivElement>, task: Task) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelectTask(task);
  }

  return (
    <div className="sticky left-0 z-20 w-64 shrink-0 border-r border-zinc-800/60 bg-zinc-900 sm:w-72">
      <div
        className="sticky top-0 z-30 flex items-center border-b border-zinc-800/60 bg-zinc-900/95 px-4"
        style={{ height: HEADER_HEIGHT }}
      >
        <span className="text-xs font-medium text-zinc-500">작업</span>
      </div>

      {sprints.map((sprint, index) => (
        <div
          key={sprint.id}
          style={{ height: SPRINT_ROW_HEIGHT }}
          className={`flex items-center gap-2.5 bg-zinc-900 px-4 ${index === sprints.length - 1 ? "border-b border-zinc-700/70" : ""}`}
        >
          <Timer className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-300">{sprint.name}</span>
          <span className="shrink-0 text-[11px] text-zinc-500">{formatSprintRange(sprint)}</span>
        </div>
      ))}

      {rows.map(({ task, inferred }) => {
        const initials = task.assignee.name.slice(0, 1);
        const isBarless = barlessTaskIds.has(task.id);

        return (
          <div
            key={task.id}
            role="button"
            tabIndex={0}
            onClick={() => onSelectTask(task)}
            onKeyDown={(event) => handleRowKeyDown(event, task)}
            style={{ height: ROW_HEIGHT }}
            className="flex cursor-pointer items-center gap-2.5 border-b border-zinc-800/60 bg-zinc-900 px-4 transition-colors hover:bg-zinc-800/60"
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(
                task.assignee.name
              )}`}
            >
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-zinc-100">{task.title}</p>
              <p className="truncate text-xs text-zinc-500">{describeSchedule(task, isBarless, inferred)}</p>
            </div>
            <StatusBadge status={task.status} />
          </div>
        );
      })}
    </div>
  );
}
