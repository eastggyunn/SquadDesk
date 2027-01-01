"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import { countOpenBugs } from "@/lib/supabase/repositories/bugs";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useBugsStore } from "@/lib/store/bugs-store";

/**
 * 사이드바 "버그 리포트" 뱃지에 쓰는 미처리 버그 수.
 * Supabase 모드는 실시간 구독이 없으므로 화면을 옮길 때마다 개수만 다시 센다 —
 * 버그 화면에서 상태를 바꾸고 나가면 뱃지가 바로 따라온다.
 */
export function useOpenBugCount(): number {
  const supabaseMode = isSupabaseConfigured();
  const pathname = usePathname();
  const { activeProject } = useActiveProject();
  const projectId = activeProject?.id ?? null;
  const mockCount = useBugsStore(
    (state) => state.bugs.filter((bug) => bug.status === "Open" || bug.status === "In Progress").length
  );
  const [remote, setRemote] = useState<{ projectId: string; count: number }>();

  useEffect(() => {
    if (!supabaseMode || !projectId) return;
    const controller = new AbortController();
    countOpenBugs(withAbortSignal(getBrowserSupabaseClient(), controller.signal), projectId)
      .then(count => {
        if (!controller.signal.aborted) setRemote({ projectId, count });
      })
      .catch(() => {
        if (!controller.signal.aborted) setRemote(undefined);
      });
    return () => controller.abort();
  }, [supabaseMode, projectId, pathname]);

  if (!supabaseMode) return mockCount;
  return remote?.projectId === projectId ? remote.count : 0;
}
