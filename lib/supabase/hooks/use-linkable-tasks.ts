"use client";

import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { listLinkableTasks, type LinkableTask } from "@/lib/supabase/repositories/builds";
import { withAbortSignal } from "@/lib/supabase/abortable-client";

/** 빌드·문서 연결 팝오버의 태스크 선택지(id·제목·상태). 실패하면 빈 목록 — 연결만 못 할 뿐 화면은 그대로 쓴다. */
export function useLinkableTasks(projectId: string | null, search = "", selectedId?: string): LinkableTask[] {
  const [result, setResult] = useState<{ projectId: string; tasks: LinkableTask[] }>();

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
          if (!controller.signal.aborted) setResult({ projectId, tasks: [] });
        });
    }, search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, search, selectedId]);

  return result?.projectId === projectId ? result.tasks : [];
}
