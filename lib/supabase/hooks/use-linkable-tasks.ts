"use client";

import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { listLinkableTasks, type LinkableTask } from "@/lib/supabase/repositories/builds";
import { withAbortSignal } from "@/lib/supabase/abortable-client";

/** 빌드·문서 연결 팝오버의 태스크 선택지(id·제목·상태). 같은 프로젝트의 이전 결과는 유지하고 조회 실패는 별도 표시한다. */
export function useLinkableTasks(projectId: string | null, search = "", selectedId?: string) {
  const [result, setResult] = useState<{ projectId: string; tasks: LinkableTask[]; error?: string }>();

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const supabase = withAbortSignal(getBrowserSupabaseClient(), controller.signal);
      listLinkableTasks(supabase, projectId, search, selectedId)
        .then((tasks) => {
          if (!controller.signal.aborted) setResult({ projectId, tasks });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult(prev => ({
              projectId, tasks: prev?.projectId === projectId ? prev.tasks : [],
              error: "연결할 작업을 불러오지 못했습니다. 다시 검색해 주세요.",
            }));
        });
    }, search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, search, selectedId]);

  return result?.projectId === projectId ? result : { tasks: [], error: undefined };
}
