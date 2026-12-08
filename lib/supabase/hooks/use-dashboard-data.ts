"use client";

import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { useLatestRequest } from "@/lib/supabase/hooks/use-latest-request";
import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
import * as dashboardRepo from "@/lib/supabase/repositories/dashboard";
import type { DashboardSnapshot } from "@/lib/supabase/repositories/dashboard";

const ACTIVITY_LIMIT = 8;

const snapshotCache = createProjectCache<DashboardSnapshot>();

export function useDashboardData(projectId: string | null, userId: string | null) {
  const cacheKey = projectId && `${projectId}:${userId ?? ""}`;
  const cached = cacheKey ? snapshotCache.get(cacheKey) : undefined;
  const [loaded, setLoaded] = useState<{ key: string; snapshot: DashboardSnapshot }>();
  const [error, setError] = useState<string | null>(null);

  const beginRequest = useLatestRequest();

  const refetch = useCallback(async () => {
    // 이 요청(또는 이 이펙트가 실행됐다는 사실 자체)을 최신 세대로 등록한다 — projectId가
    // null로 바뀌는 경우를 포함해 항상 가장 먼저 실행되어야, 그 이전에 떠 있던 요청이
    // 뒤늦게 도착해도 "낡은 세대"로 판정되어 무시된다.
    const { isCurrent, signal } = beginRequest();

    setError(null);
    if (!projectId || !cacheKey) return;
    try {
      const supabase = withAbortSignal(getBrowserSupabaseClient(), signal);
      const snapshot = await dashboardRepo.loadDashboardSnapshot(supabase, projectId, userId, ACTIVITY_LIMIT);
      if (!isCurrent()) return; // 그 사이 다른 프로젝트로 전환됨 — 이 응답은 버린다.
      snapshotCache.set(cacheKey, snapshot);
      setLoaded({ key: cacheKey, snapshot });
    } catch (err) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : "대시보드 데이터를 불러오지 못했습니다.");
    }
  }, [projectId, userId, cacheKey, beginRequest]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const snapshot = loaded?.key === cacheKey ? loaded?.snapshot : cached;
  return { snapshot, isLoading: Boolean(cacheKey && !snapshot && !error), error };
}
