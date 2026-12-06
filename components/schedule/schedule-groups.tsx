"use client";

import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import type { Sprint } from "@/lib/types";
import { SPRING } from "@/lib/motion";
import { compareSprints, findCurrentSprint, getSprintPhase } from "@/lib/sprint-utils";
import { ROW_HEIGHT, type ScheduleRow } from "./gantt-utils";

/** 스프린트에 속하지 않은 작업 묶음의 키. */
export const NO_SPRINT_KEY = "__none__";

/** 일정 화면의 한 묶음 — 스프린트 줄 하나와 그 아래 들여 쓴 작업들. sprint가 null이면 「스프린트 없음」. */
export interface ScheduleGroup {
  key: string;
  sprint: Sprint | null;
  rows: ScheduleRow[];
}

/**
 * 스프린트 순서(시작일 순, 기간 미정은 뒤)대로 작업을 묶는다. 스프린트는 작업이 없어도 줄을 남겨
 * 로드맵의 기간 막대가 보이게 하고, 「스프린트 없음」은 작업이 있을 때만 맨 뒤에 둔다.
 */
export function buildScheduleGroups(sprints: Sprint[], rows: ScheduleRow[]): ScheduleGroup[] {
  const groups = [...sprints].sort(compareSprints).map<ScheduleGroup>((sprint) => ({
    key: sprint.id,
    sprint,
    rows: [],
  }));
  const byKey = new Map(groups.map((group) => [group.key, group]));
  const loose: ScheduleRow[] = [];

  rows.forEach((row) => {
    const group = row.task.sprintId ? byKey.get(row.task.sprintId) : undefined;
    (group ? group.rows : loose).push(row);
  });

  if (loose.length > 0) groups.push({ key: NO_SPRINT_KEY, sprint: null, rows: loose });
  return groups;
}

/** 「진행 중」으로 볼 스프린트 — 오늘이 기간 안에 든 것, 없으면 가장 가까운 다음 스프린트. */
export function getRunningSprintKeys(sprints: Sprint[]): Set<string> {
  const running = sprints.filter((sprint) => getSprintPhase(sprint) === "running");
  if (running.length > 0) return new Set(running.map((sprint) => sprint.id));
  const next = findCurrentSprint(sprints);
  return new Set(next ? [next.id] : []);
}

/**
 * 묶음 아래 작업 줄을 접고 편다. 작업 목록과 간트 양쪽이 같은 높이·같은 스프링으로 움직여
 * 두 열의 줄이 어긋나지 않는다.
 */
export function CollapsibleRows({ expanded, count, children }: { expanded: boolean; count: number; children: ReactNode }) {
  // 접힌 묶음은 줄을 아예 그리지 않는다 — 접히는 동안만 남겨 두고, 다 접히면 비운다.
  const [isMounted, setIsMounted] = useState(expanded);
  if (expanded && !isMounted) setIsMounted(true);

  return (
    <motion.div
      initial={false}
      animate={{ height: expanded ? count * ROW_HEIGHT : 0 }}
      transition={SPRING.collapse}
      onAnimationComplete={() => {
        if (!expanded) setIsMounted(false);
      }}
      className="overflow-hidden"
    >
      {isMounted && children}
    </motion.div>
  );
}
