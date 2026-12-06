"use client";

import { useMemo, useState } from "react";
import { Inbox, Layers } from "lucide-react";
import type { Task } from "@/lib/types";
import type { WorkDomain } from "@/lib/store/work-domains-store";
import { ContextPanel, PanelDivider, PanelItem, PanelSection } from "@/components/layout/context-panel";

/** 패널 선택값 — ALL_DOMAINS(모든 직군을 쌓아 보기), UNCLASSIFIED(미분류 작업), 그 밖은 업무 영역 id. */
export const ALL_DOMAINS = "all";
export const UNCLASSIFIED = "unclassified";

/**
 * 직군 패널의 데이터와 선택 상태 — 업무 영역·일정 화면이 같이 쓴다.
 * 고른 영역이 삭제됐거나 미분류 작업이 모두 정리되면 전체 보기로 돌아간다.
 */
export function useDomainFilter(tasks: Task[], domains: WorkDomain[]) {
  const { tasksByDomain, unclassifiedTasks } = useMemo(() => {
    const domainIds = new Set(domains.map((domain) => domain.id));
    const byDomain = new Map<string, Task[]>();
    const unclassified: Task[] = [];

    for (const task of tasks) {
      if (task.domainId && domainIds.has(task.domainId)) {
        const existing = byDomain.get(task.domainId);
        if (existing) existing.push(task);
        else byDomain.set(task.domainId, [task]);
      } else {
        unclassified.push(task);
      }
    }

    return { tasksByDomain: byDomain, unclassifiedTasks: unclassified };
  }, [tasks, domains]);

  const [requested, setSelection] = useState<string>(ALL_DOMAINS);
  const selectedDomain = domains.find((domain) => domain.id === requested) ?? null;
  const selection =
    selectedDomain || (requested === UNCLASSIFIED && unclassifiedTasks.length > 0) ? requested : ALL_DOMAINS;

  /** 지금 선택으로 보이는 작업 — 전체면 모든 작업. */
  const visibleTasks = selectedDomain
    ? (tasksByDomain.get(selectedDomain.id) ?? NO_TASKS)
    : selection === UNCLASSIFIED
      ? unclassifiedTasks
      : tasks;

  return { tasksByDomain, unclassifiedTasks, selection, setSelection, selectedDomain, visibleTasks };
}

const NO_TASKS: Task[] = [];

interface DomainPanelProps {
  domains: WorkDomain[];
  tasksByDomain: Map<string, Task[]>;
  unclassifiedTasks: Task[];
  totalTasks: Task[];
  selection: string;
  onSelect: (selection: string) => void;
}

const remainingOf = (tasks: Task[]) => tasks.filter((task) => task.status !== "Done").length;
const progressOf = (tasks: Task[]) =>
  tasks.length > 0 ? Math.round((tasks.filter((task) => task.status === "Done").length / tasks.length) * 100) : 0;

/**
 * 업무 영역 화면의 글래스 패널 — 직군마다 진행률·남은 작업 수를 나란히 보여줘 스크롤 없이
 * 직군끼리 비교한다(PM·리드용 한눈에 보기). 하나를 고르면 본문에 그 직군만 남는다(팀원용).
 */
export function DomainPanel({
  domains,
  tasksByDomain,
  unclassifiedTasks,
  totalTasks,
  selection,
  onSelect,
}: DomainPanelProps) {
  return (
    <ContextPanel>
      {/* 칸반 패널과 같은 순서 — 맨 위 "모아 보기"(전체 → 분류 안 된 것), 그 아래 개별 직군. */}
      <PanelSection title="모아 보기">
        <PanelItem
          active={selection === ALL_DOMAINS}
          onClick={() => onSelect(ALL_DOMAINS)}
          count={remainingOf(totalTasks)}
          progress={progressOf(totalTasks)}
          icon={<Layers className="h-4 w-4 shrink-0 text-zinc-500" />}
        >
          전체 작업
        </PanelItem>
        {unclassifiedTasks.length > 0 && (
          <PanelItem
            active={selection === UNCLASSIFIED}
            onClick={() => onSelect(UNCLASSIFIED)}
            count={remainingOf(unclassifiedTasks)}
            icon={<Inbox className="h-4 w-4 shrink-0 text-zinc-500" />}
          >
            미분류 작업
          </PanelItem>
        )}
      </PanelSection>

      <PanelDivider />

      <PanelSection title="직군 · 남은 작업">
        {domains.map((domain) => {
          const tasks = tasksByDomain.get(domain.id) ?? [];
          return (
            <PanelItem
              key={domain.id}
              active={selection === domain.id}
              onClick={() => onSelect(domain.id)}
              count={remainingOf(tasks)}
              progress={progressOf(tasks)}
            >
              {domain.label}
            </PanelItem>
          );
        })}
        {domains.length === 0 && <p className="px-3 py-1 text-xs text-zinc-600">등록된 업무 영역이 없습니다</p>}
      </PanelSection>
    </ContextPanel>
  );
}
