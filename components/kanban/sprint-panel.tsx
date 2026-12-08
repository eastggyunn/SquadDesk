"use client";

import { Archive, Layers, Settings2, Timer } from "lucide-react";
import type { Sprint, Task } from "@/lib/types";
import { describeSprintPhase, formatSprintRange } from "@/lib/sprint-utils";
import { ContextPanel, PanelDivider, PanelItem, PanelSection } from "@/components/layout/context-panel";
import { SprintBuildsLink } from "@/components/builds/sprint-builds-link";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { ProgressFill } from "@/components/ui/progress-fill";

interface SprintPanelProps {
  sprints: Sprint[];
  tasks: Task[];
  knownSprintIds: Set<string>;
  /** 오늘이 기간 안에 드는 스프린트 — 「진행 중」 표시. 곧 시작할 스프린트는 여기에 들어오지 않는다. */
  runningSprintId: string | null;
  /** 스프린트 id, "backlog"(스프린트 없음), "all"(전체). */
  selection: string;
  onSelect: (selection: string) => void;
  selectedSprint: Sprint | null;
  doneCount: number;
  totalCount: number;
  showBuildsLink: boolean;
  onManageSprints: () => void;
}

/** 칸반 화면의 글래스 패널 — 스프린트 목록(작업 수)과 고른 스프린트의 진행 상황·관리. */
export function SprintPanel({
  sprints,
  tasks,
  knownSprintIds,
  runningSprintId,
  selection,
  onSelect,
  selectedSprint,
  doneCount,
  totalCount,
  showBuildsLink,
  onManageSprints,
}: SprintPanelProps) {
  const backlogCount = tasks.filter((task) => !task.sprintId || !knownSprintIds.has(task.sprintId)).length;
  const progressPercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const rangeLabel = selectedSprint ? formatSprintRange(selectedSprint) : "";
  const phaseLabel = selectedSprint ? describeSprintPhase(selectedSprint) : "";

  return (
    <ContextPanel>
      {/* 업무 영역·일정 패널과 같은 순서 — 맨 위 "모아 보기"(전체 → 분류 안 된 것), 그 아래 개별 항목. */}
      <PanelSection title="모아 보기">
        <PanelItem
          active={selection === "all"}
          onClick={() => onSelect("all")}
          count={tasks.length}
          icon={<Layers className="h-4 w-4 shrink-0 text-zinc-500" />}
        >
          전체 작업
        </PanelItem>
        <PanelItem
          active={selection === "backlog"}
          onClick={() => onSelect("backlog")}
          count={backlogCount}
          icon={<Archive className="h-4 w-4 shrink-0 text-zinc-500" />}
        >
          백로그
        </PanelItem>
      </PanelSection>

      <PanelDivider />

      <PanelSection
        title="스프린트"
        action={
          <button
            type="button"
            onClick={onManageSprints}
            title="스프린트 관리"
            aria-label="스프린트 관리"
            className="rounded-md p-1.5 text-zinc-500 transition-[color,background-color,transform] duration-150 hover:bg-surface-hover hover:text-zinc-200 motion-control-press"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>
        }
      >
        {sprints.map((sprint) => (
          <PanelItem
            key={sprint.id}
            active={selection === sprint.id}
            onClick={() => onSelect(sprint.id)}
            count={tasks.filter((task) => task.sprintId === sprint.id).length}
            icon={
              <Timer
                className={`h-4 w-4 shrink-0 ${sprint.id === runningSprintId ? "text-emerald-400" : "text-zinc-500"}`}
                aria-label={sprint.id === runningSprintId ? "진행 중" : undefined}
              />
            }
          >
            {sprint.name}
          </PanelItem>
        ))}
        {sprints.length === 0 && <p className="px-3 py-1 text-xs text-zinc-600">아직 스프린트가 없습니다</p>}
      </PanelSection>

      {selectedSprint && (
        <>
          <PanelDivider />
          <div className="flex flex-col gap-2 px-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-xs text-zinc-500">{rangeLabel}</span>
              {phaseLabel !== rangeLabel && <span className="shrink-0 text-xs text-zinc-500">{phaseLabel}</span>}
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-light tracking-[-0.04em] text-zinc-50">
                <AnimatedNumber value={progressPercent} />%
              </span>
              <span className="text-xs tabular-nums text-zinc-500">
                {doneCount}/{totalCount} 완료
              </span>
            </div>
            <span className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <ProgressFill percent={progressPercent} />
            </span>
            {showBuildsLink && <SprintBuildsLink sprintId={selectedSprint.id} />}
          </div>
        </>
      )}
    </ContextPanel>
  );
}
