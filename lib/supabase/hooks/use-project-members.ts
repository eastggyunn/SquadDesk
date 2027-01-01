"use client";

import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { listProjectMembers, type ProjectMemberOption } from "@/lib/supabase/repositories/project-members";

export interface UseProjectMembersResult {
  members: ProjectMemberOption[];
  isLoading: boolean;
  error?: string;
}

/**
 * 활성 프로젝트 멤버 목록 조회 + 로딩 상태. 조회 실패와 로딩 상태를 따로 알린다.
 * 로딩 상태가 필요 없는 기존 호출부는 아래 useProjectMembers(배열만 반환)를 그대로 쓴다.
 */
export function useProjectMembersWithStatus(projectId: string | null): UseProjectMembersResult {
  const [result, setResult] = useState<{ projectId: string; members: ProjectMemberOption[]; error?: string }>();
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const commit = (members: ProjectMemberOption[], error?: string) => {
      if (!controller.signal.aborted) setResult({ projectId, members, error });
    };
    listProjectMembers(withAbortSignal(getBrowserSupabaseClient(), controller.signal), projectId)
      .then(members => commit(members)).catch(() => commit([], "멤버 목록을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요."));
    return () => controller.abort();
  }, [projectId]);

  return result?.projectId === projectId
    ? { members: result.members, isLoading: false, error: result.error }
    : { members: [], isLoading: Boolean(projectId) };
}

/** 활성 프로젝트 멤버 목록(담당자/보고자 선택지). 실패하면 빈 목록으로 조용히 대체한다. */
export function useProjectMembers(projectId: string | null): ProjectMemberOption[] {
  return useProjectMembersWithStatus(projectId).members;
}
