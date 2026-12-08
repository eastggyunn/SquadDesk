"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Task, TaskStatus } from "@/lib/types";
import type { AttachmentRow } from "@/lib/supabase/schema";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { useLatestRequest } from "@/lib/supabase/hooks/use-latest-request";
import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
import * as tasksRepo from "@/lib/supabase/repositories/tasks";
import type { SavedAttachmentTarget } from "@/lib/supabase/repositories/attachments";
import type { TaskWriteInput } from "@/lib/supabase/repositories/tasks";

export type { TaskWriteInput };

interface UseSupabaseTasksResult {
  tasks: Task[];
  isLoading: boolean;
  error: string | null;
  saveTask: (input: TaskWriteInput, files: Map<string, File>, saved: SavedAttachmentTarget) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  moveTask: (taskId: string, toStatus: TaskStatus) => Promise<void>;
}

/**
 * KanbanBoard가 Zustand useTasksStore와 동일한 모양(tasks + CRUD 함수)으로
 * 쓸 수 있도록 감싼 Supabase 데이터 훅. projectId/reporterId가 없으면(활성
 * 프로젝트 미배정) 아무 것도 조회/쓰기하지 않는다.
 *
 * 다른 멤버의 변경은 tasks·작업 첨부(attachments) postgres_changes를 구독해 받는다.
 * 이벤트 행만으로는 담당자/첨부까지 채운 Task를 만들 수 없으므로, 짧게 모아(debounce)
 * 조용히(로딩 표시 없이) 목록 전체를 다시 조회한다. 재연결 시에도 끊긴 동안 놓친
 * 변경을 메우려고 한 번 다시 조회한다.
 *
 * saveTask는 실패 시 에러를 표시(setError)만 하지 않고 다시 던진다 —
 * 호출부(TaskForm)가 이를 await로 잡아 폼을 닫지 않고 재시도할 수 있게 하기 위함이다.
 */
/** 프로젝트별 마지막 목록(project-cache) — 화면을 옮길 때 먼저 보여 주고 조용히 새로 읽는다. */
const tasksCache = createProjectCache<Task[]>();

export function useSupabaseTasks(projectId: string | null, reporterId: string | null): UseSupabaseTasksResult {
  const [tasks, setTasks] = useState<Task[]>(() => (projectId ? (tasksCache.get(projectId) ?? []) : []));
  const currentTasks = useRef(tasks);
  currentTasks.current = tasks;
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const beginRequest = useLatestRequest();

  /** silent: realtime 재조회 — 로딩 표시를 띄우지 않고, 실패해도 기존 목록/에러를 덮지 않는다. */
  const refetch = useCallback(async (options?: { silent?: boolean }) => {
    const { isCurrent, signal } = beginRequest();
    if (!projectId) {
      setTasks([]);
      setIsLoading(false);
      return;
    }
    const cached = tasksCache.get(projectId);
    // 프로젝트를 바꿔 들어올 때만 캐시를 먼저 보여 준다. realtime 재조회(silent)는 지금 목록이 더 새롭다.
    if (cached && !options?.silent) setTasks(cached);
    // 이 프로젝트를 이미 한 번 읽었으면 로딩 표시 없이 새로 읽는다.
    const silent = (options?.silent ?? false) || Boolean(cached);
    if (!silent) {
      setIsLoading(true);
      setError(null);
    }
    try {
      const supabase = withAbortSignal(getBrowserSupabaseClient(), signal);
      const rows = await tasksRepo.listTasks(supabase, projectId);
      if (!isCurrent()) return; // 그 사이 다른 프로젝트로 전환됨 — 이 응답은 버린다.
      tasksCache.set(projectId, rows);
      setTasks(rows);
    } catch (err) {
      if (!isCurrent() || silent) return;
      setError(err instanceof Error ? err.message : "작업 목록을 불러오지 못했습니다.");
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [projectId, beginRequest]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  useEffect(() => {
    if (!projectId) return;
    const supabase = getBrowserSupabaseClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasSubscribed = false;
    // 작업 저장은 tasks 행과 첨부 행을 연달아 쓰므로 이벤트가 몰려 온다 — 한 번만 재조회한다.
    const scheduleRefetch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refetch({ silent: true }), 250);
    };
    const filter = `project_id=eq.${projectId}`;

    const tasksRef = currentTasks;
    const realtimeChannel = supabase
      .channel(`tasks-${projectId}-${crypto.randomUUID()}`, { config: { private: true } })
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter }, (payload) => {
        if (payload.eventType !== "DELETE") scheduleRefetch();
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "tasks" }, (payload) => {
        if (tasksRef.current.some((task) => task.id === payload.old.id)) scheduleRefetch();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "attachments", filter }, (payload) => {
        if (payload.eventType === "DELETE") return;
        const row = payload.new as AttachmentRow;
        if (row.target_type === "task") scheduleRefetch();
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "attachments" }, (payload) => {
        if (tasksRef.current.some((task) => task.attachments?.some(({ id }) => id === payload.old.id))) scheduleRefetch();
      })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (hasSubscribed) scheduleRefetch();
        hasSubscribed = true;
      });

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(realtimeChannel);
    };
  }, [projectId, refetch]);

  async function saveTask(input: TaskWriteInput, files: Map<string, File>, saved: SavedAttachmentTarget) {
    if (!projectId || !reporterId) throw new Error("활성 프로젝트를 확인해주세요.");
    setError(null);
    try {
      await tasksRepo.saveTask(getBrowserSupabaseClient(), projectId, reporterId, input, files, saved);
      await refetch();
    } catch (err) {
      const error = err instanceof Error ? err : new Error("작업을 저장하지 못했습니다.");
      setError(error.message);
      throw error;
    }
  }

  async function deleteTask(taskId: string) {
    if (!projectId) return;
    setError(null);
    try {
      const supabase = getBrowserSupabaseClient();
      await tasksRepo.deleteTask(supabase, projectId, taskId);
      await refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "작업을 삭제하지 못했습니다.");
    }
  }

  async function moveTask(taskId: string, toStatus: TaskStatus) {
    if (!projectId) return;
    setError(null);
    try {
      const supabase = getBrowserSupabaseClient();
      await tasksRepo.moveTaskStatus(supabase, projectId, taskId, toStatus);
      await refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : "작업 상태를 변경하지 못했습니다.");
    }
  }

  // 이 프로젝트를 아직 한 번도 읽지 못했으면(첫 조회 전·조회 중) "작업 0건"이 아니라 로딩으로 본다 —
  // 첫 진입 때 빈 보드가 잠깐 보였다가 채워지지 않게.
  const isFirstLoad = projectId !== null && !tasksCache.has(projectId) && error === null;

  return { tasks, isLoading: isLoading || isFirstLoad, error, saveTask, deleteTask, moveTask };
}
