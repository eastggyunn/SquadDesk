"use client";

import { useCallback, useEffect, useState } from "react";
import type { Sprint } from "@/lib/types";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { useLatestRequest } from "@/lib/supabase/hooks/use-latest-request";
import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
import * as sprintsRepo from "@/lib/supabase/repositories/sprints";
import { compareSprints } from "@/lib/sprint-utils";

export interface UseSupabaseSprintsResult {
  sprints: Sprint[];
  error: string | null;
  addSprint: (input: sprintsRepo.SprintWriteInput) => Promise<Sprint | null>;
  updateSprint: (sprintId: string, input: sprintsRepo.SprintWriteInput) => Promise<boolean>;
  removeSprint: (sprintId: string) => Promise<boolean>;
  /** fromSprintId와 그 뒤 스프린트를 days일 민다. withTasks면 소속 작업의 날짜도 함께 민다. */
  shiftSprints: (fromSprintId: string, days: number, withTasks: boolean) => Promise<boolean>;
}

/** 활성 프로젝트의 스프린트 목록 + CRUD. projectId가 없으면 아무 것도 조회/쓰기하지 않는다. */
const sprintsCache = createProjectCache<Sprint[]>();

export function useSupabaseSprints(projectId: string | null): UseSupabaseSprintsResult {
  const [sprints, setSprints] = useState<Sprint[]>(() => (projectId ? (sprintsCache.get(projectId) ?? []) : []));
  const [error, setError] = useState<string | null>(null);
  const beginRequest = useLatestRequest();

  const refetch = useCallback(async () => {
    const { isCurrent, signal } = beginRequest();
    if (!projectId) {
      setSprints([]);
      return;
    }
    setError(null);
    const cached = sprintsCache.get(projectId);
    setSprints(cached ?? []);
    try {
      const rows = await sprintsRepo.listSprints(withAbortSignal(getBrowserSupabaseClient(), signal), projectId);
      if (!isCurrent()) return;
      sprintsCache.set(projectId, rows);
      setSprints(rows);
    } catch (err) {
      if (isCurrent()) setError(err instanceof Error ? err.message : "스프린트를 불러오지 못했습니다.");
    }
  }, [projectId, beginRequest]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  function commit(update: (prev: Sprint[]) => Sprint[]) {
    if (!projectId) return;
    beginRequest();
    const next = update(sprintsCache.get(projectId) ?? sprints);
    sprintsCache.set(projectId, next);
    setSprints(next);
  }

  async function addSprint(input: sprintsRepo.SprintWriteInput) {
    if (!projectId) return null;
    setError(null);
    try {
      const sprint = await sprintsRepo.createSprint(getBrowserSupabaseClient(), projectId, input);
      commit((prev) => [...prev, sprint].sort(compareSprints));
      return sprint;
    } catch (err) {
      setError(err instanceof Error ? err.message : "스프린트를 만들지 못했습니다.");
      return null;
    }
  }

  async function updateSprint(sprintId: string, input: sprintsRepo.SprintWriteInput) {
    if (!projectId) return false;
    setError(null);
    try {
      const sprint = await sprintsRepo.updateSprint(getBrowserSupabaseClient(), projectId, sprintId, input);
      commit((prev) =>
        prev.map((item) => (item.id === sprintId ? sprint : item)).sort(compareSprints)
      );
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "스프린트를 저장하지 못했습니다.");
      return false;
    }
  }

  async function removeSprint(sprintId: string) {
    if (!projectId) return false;
    setError(null);
    try {
      await sprintsRepo.deleteSprint(getBrowserSupabaseClient(), projectId, sprintId);
      commit((prev) => prev.filter((item) => item.id !== sprintId));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "스프린트를 삭제하지 못했습니다.");
      return false;
    }
  }

  // 소속 작업 날짜는 작업 훅이 tasks realtime으로 받아 다시 읽는다.
  async function shiftSprints(fromSprintId: string, days: number, withTasks: boolean) {
    if (!projectId || !sprints.some((sprint) => sprint.id === fromSprintId)) return false;
    setError(null);
    try {
      const shifted = await sprintsRepo.shiftSprints(getBrowserSupabaseClient(), fromSprintId, days, withTasks);
      const byId = new Map(shifted.map((sprint) => [sprint.id, sprint]));
      commit((prev) => prev.map((item) => byId.get(item.id) ?? item).sort(compareSprints));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "일정을 옮기지 못했습니다.");
      return false;
    }
  }

  return { sprints, error, addSprint, updateSprint, removeSprint, shiftSprints };
}
