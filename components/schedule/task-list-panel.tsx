import type { KeyboardEvent } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Inbox, Timer } from "lucide-react";
import type { Task } from "@/lib/types";
import { describeSprintPhase, formatSprintRange, getSprintPhase } from "@/lib/sprint-utils";
import { SPRING } from "@/lib/motion";
import { UserAvatar } from "@/components/profile/user-avatar";
import { StatusBadge } from "./status-badge";
import { HEADER_HEIGHT, ROW_HEIGHT, SPRINT_ROW_HEIGHT } from "./gantt-utils";
import { CollapsibleRows, type ScheduleGroup } from "./schedule-groups";

interface TaskListPanelProps {
  /** 스프린트별 묶음 — 간트와 같은 순서·높이. */
  groups: ScheduleGroup[];
  expandedKeys: Set<string>;
  onToggleGroup: (key: string) => void;
  onSelectTask: (task: Task) => void;
  /** 막대가 없는(기간 미정) 작업 — 행에 '기간 미정'을 표시한다. */
  barlessTaskIds: Set<string>;
}

function describeSchedule(task: Task, isBarless: boolean, isInferred: boolean) {
  if (isBarless && (isInferred || task.startDate || task.dueDate)) return task.assignee.name + " · 표시 기간 밖";
  if (isBarless) return `${task.assignee.name} · 기간 미정`;
  if (isInferred) return `${task.assignee.name} · 스프린트 기간`;
  return task.assignee.name;
}

export function TaskListPanel({ groups, expandedKeys, onToggleGroup, onSelectTask, barlessTaskIds }: TaskListPanelProps) {
  function handleRowKeyDown(event: KeyboardEvent<HTMLDivElement>, task: Task) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelectTask(task);
  }

  return (
    // 휴대폰은 목록을 좁혀 막대 쪽에 자리를 남긴다(아바타·상태 배지·스프린트 기간은 뺀다 — 담당자 이름은 둘째 줄에 있다).
    <div className="sticky left-0 z-20 w-36 shrink-0 border-r border-zinc-800/60 bg-zinc-900 sm:w-64 md:w-72">
      <div
        className="sticky top-0 z-30 flex items-center border-b border-zinc-800/60 bg-zinc-900/95 px-4"
        style={{ height: HEADER_HEIGHT }}
      >
        <span className="text-xs font-medium text-zinc-500">스프린트 · 작업</span>
      </div>

      {groups.map(({ key, sprint, rows }) => {
        const expanded = expandedKeys.has(key);
        const isRunning = sprint ? getSprintPhase(sprint) === "running" : false;

        return (
          <div key={key}>
            <button
              type="button"
              onClick={() => onToggleGroup(key)}
              aria-expanded={expanded}
              style={{ height: SPRINT_ROW_HEIGHT }}
              className="flex w-full items-center gap-2 border-b border-zinc-800/60 bg-zinc-950/40 px-3 text-left transition-colors hover:bg-zinc-800/50"
            >
              <motion.span animate={{ rotate: expanded ? 90 : 0 }} transition={SPRING.popover} className="flex shrink-0">
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
              </motion.span>
              {sprint ? (
                <Timer className={`h-3.5 w-3.5 shrink-0 ${isRunning ? "text-cyan-400" : "text-zinc-500"}`} />
              ) : (
                <Inbox className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              )}
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200">
                {sprint?.name ?? "스프린트 없음"}
                <span className="ml-1.5 font-normal text-zinc-500">{rows.length}</span>
              </span>
              {sprint && (
                <span
                  className={`shrink-0 text-[11px] max-sm:hidden ${isRunning ? "text-cyan-400" : "text-zinc-500"}`}
                  title={formatSprintRange(sprint)}
                >
                  {isRunning ? describeSprintPhase(sprint) : formatSprintRange(sprint)}
                </span>
              )}
            </button>

            <CollapsibleRows expanded={expanded} count={rows.length}>
              {rows.map(({ task, inferred }) => (
                <div
                  key={task.id}
                  role="button"
                  tabIndex={expanded ? 0 : -1}
                  onClick={() => onSelectTask(task)}
                  onKeyDown={(event) => handleRowKeyDown(event, task)}
                  style={{ height: ROW_HEIGHT }}
                  className="flex cursor-pointer items-center gap-2.5 border-b border-zinc-800/60 bg-zinc-900 pl-4 pr-3 transition-colors hover:bg-zinc-800/60 sm:pl-8 sm:pr-4"
                >
                  <UserAvatar name={task.assignee.name} className="h-6 w-6 shrink-0 text-[11px] max-sm:hidden" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-zinc-100">{task.title}</p>
                    <p className="truncate text-xs text-zinc-500">
                      {describeSchedule(task, barlessTaskIds.has(task.id), inferred)}
                    </p>
                  </div>
                  <span className="flex shrink-0 max-sm:hidden">
                    <StatusBadge status={task.status} />
                  </span>
                </div>
              ))}
            </CollapsibleRows>
          </div>
        );
      })}
    </div>
  );
}
