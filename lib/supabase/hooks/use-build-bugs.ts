import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import type { BugRow } from "@/lib/supabase/schema";

export type BuildBug = Pick<BugRow,"id" | "title" | "status" | "found_build_id" | "fixed_build_id">;

export function useBuildBugs(projectId: string | null) {
  const [bugs, setBugs] = useState<BuildBug[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBugs([]);
    setError(null);
    if (!projectId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load(id: string) {
      const rows: BuildBug[] = [];
      for (;;) {
        let query = getBrowserSupabaseClient().from("bugs")
          .select("id,title,status,found_build_id,fixed_build_id")
          .eq("project_id", id).or("found_build_id.not.is.null,fixed_build_id.not.is.null")
          .order("id").limit(200);
        if (rows.length) query = query.gt("id", rows[rows.length-1].id);
        const { data, error } = await query.abortSignal(signal);
        if (signal.aborted) return;
        if (error) { setError("빌드별 버그를 불러오지 못했습니다."); return; }
        rows.push(...data);
        if (data.length < 200) break;
      }
      setBugs(rows);
    }
    void load(projectId);
    return () => controller.abort();
  }, [projectId]);
  const byBuild = new Map<string, BuildBug[]>();
  for (const bug of bugs) {
    for (const id of new Set([bug.found_build_id, bug.fixed_build_id])) {
      if (!id) continue;
      if (!byBuild.has(id)) byBuild.set(id, []);
      byBuild.get(id)!.push(bug);
    }
  }
  return { byBuild, error };
}
