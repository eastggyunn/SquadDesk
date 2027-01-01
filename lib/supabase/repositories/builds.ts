import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskStatus } from "@/lib/types";
import type { BuildLinkRow, BuildRow, Database } from "../schema";

type Client = SupabaseClient<Database>;

export const BUILD_PAGE_SIZE = 50;

/** 프로젝트의 최근 빌드(새것부터). 빌드 행은 webhook·연결 액션(서버)만 만든다. */
export async function listProjectBuilds(supabase: Client, projectId: string, linkedIds: string[] = []): Promise<BuildRow[]> {
  const { data, error } = await supabase
    .from("builds")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(BUILD_PAGE_SIZE);
  if (error) throw error;
  const rows = data ?? [];
  const recent = new Set(rows.map(row => row.id));
  const missing = linkedIds.filter(id => !recent.has(id));
  for (let start = 0; start < missing.length; start += BUILD_PAGE_SIZE) {
    const page = await supabase.from("builds").select("*").eq("project_id", projectId)
      .in("id", missing.slice(start, start + BUILD_PAGE_SIZE));
    if (page.error) throw page.error;
    rows.push(...page.data);
  }
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** 목록·서랍에 쓰는 빌드 제목: 커밋 메시지 첫 줄, 없으면(Release 등) 파일 이름. */
export function buildTitle(build: Pick<BuildRow, "commit_message" | "name">): string {
  return build.commit_message?.split("\n")[0] || build.name;
}

/** 다운로드 주소(서버가 GitHub 임시 URL로 리다이렉트). 멤버 확인과 만료 처리는 라우트가 한다. */
export function buildDownloadHref(buildId: string): string {
  return `/api/builds/${buildId}/download`;
}

// ---- 빌드 ↔ 태스크 / 스프린트 연결 (build_links) ----

export type BuildLinkTarget = { taskId: string } | { sprintId: string };

const UNIQUE_VIOLATION_CODE = "23505";

/** 프로젝트의 모든 빌드 연결. ID 순으로 나눠 읽고 화면에서 나눠 쓴다. */
export async function listProjectBuildLinks(supabase: Client, projectId: string): Promise<BuildLinkRow[]> {
  const rows: BuildLinkRow[] = [];
  for (;;) {
    let query = supabase.from("build_links").select("*").eq("project_id", projectId).order("id").limit(500);
    if (rows.length) query = query.gt("id", rows[rows.length - 1].id);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

/**
 * 빌드를 태스크 또는 스프린트에 연결한다. linked_by는 DB 기본값(auth.uid())이 채우고,
 * 같은 프로젝트인지는 트리거가 확인한다. 이미 연결돼 있으면 조용히 성공으로 본다.
 * 태스크에 연결하면 담당자에게 build_linked 알림이 간다(DB 트리거).
 */
export async function linkBuild(supabase: Client, projectId: string, buildId: string, target: BuildLinkTarget) {
  const { error } = await supabase.from("build_links").insert({
    project_id: projectId,
    build_id: buildId,
    task_id: "taskId" in target ? target.taskId : null,
    sprint_id: "sprintId" in target ? target.sprintId : null,
  });
  if (error && error.code !== UNIQUE_VIOLATION_CODE) throw error;
}

export async function unlinkBuild(supabase: Client, projectId: string, linkId: string): Promise<void> {
  const result = await supabase.from("build_links").delete().eq("project_id", projectId)
    .eq("id", linkId).select("id").maybeSingle();
  if (result.error) throw result.error;
  if (result.data) return;
  const permission = await supabase.rpc("is_project_writable", { p_project_id: projectId });
  if (permission.error || !permission.data) throw new Error("프로젝트를 수정할 권한이 없습니다.");
  const remaining = await supabase.from("build_links").select("project_id").eq("project_id", projectId)
    .eq("id", linkId).maybeSingle();
  if (remaining.error || remaining.data) throw new Error("연결 해제를 확인할 수 없습니다.");
}

/** 연결 팝오버의 태스크 선택지(최근 수정 순). 칸반 훅 전체를 띄우지 않으려고 제목만 읽는다. */
export interface LinkableTask {
  id: string;
  title: string;
  status: TaskStatus;
}

/** 연결 선택지용 작업(id·제목·상태) — 빌드 연결과 문서 연결이 같이 쓴다. */
export async function listLinkableTasks(
  supabase: Client,
  projectId: string,
  search = "",
  selectedId?: string
): Promise<LinkableTask[]> {
  let query = supabase
    .from("tasks")
    .select("id, title, status")
    .eq("project_id", projectId)
    .order("updated_at", { ascending: false })
    .order("id")
    .limit(300);
  // PostgREST는 *도 와일드카드로 처리한다. 제목에서 실제 별표는 정규식으로 찾는다.
  if (search.includes("*")) query = query.filter("title", "imatch", search.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"));
  else if (search) query = query.ilike("title", "%" + search.replace(/[\\%_]/g, "\\$&") + "%");
  const { data, error } = await query;
  if (error) throw error;
  if (!selectedId || data.some(({ id }) => id === selectedId)) return data;
  const selected = await supabase.from("tasks").select("id,title,status")
    .eq("project_id", projectId).eq("id", selectedId).maybeSingle();
  if (selected.error) throw selected.error;
  return selected.data ? [selected.data, ...data] : data;
}

/** 칸반 스프린트 헤더의 "빌드 N개". */
export async function countSprintBuilds(supabase: Client, sprintId: string): Promise<number> {
  const { count, error } = await supabase
    .from("build_links")
    .select("id", { count: "exact", head: true })
    .eq("sprint_id", sprintId);
  if (error) throw error;
  return count ?? 0;
}
