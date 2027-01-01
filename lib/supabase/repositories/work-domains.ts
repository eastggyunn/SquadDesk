import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { WorkDomain } from "@/lib/store/work-domains-store";
import type { Database } from "../schema";
import { mapWorkDomainRowToWorkDomain } from "../mappers";

type Client = SupabaseClient<Database>;

/** Postgres 유니크 제약 위반(23505) — 같은 프로젝트에 이름이 겹치는 업무 영역이 이미 있을 때. */
const UNIQUE_VIOLATION_CODE = "23505";
const DUPLICATE_LABEL_MESSAGE = "이미 같은 이름의 업무 영역이 있습니다.";

export class DuplicateWorkDomainLabelError extends Error {}

function throwWorkDomainWriteError(error: PostgrestError | null): asserts error is null {
  if (!error) return;
  throw error.code === UNIQUE_VIOLATION_CODE ? new DuplicateWorkDomainLabelError(DUPLICATE_LABEL_MESSAGE) : error;
}

export async function listWorkDomains(supabase: Client, projectId: string): Promise<WorkDomain[]> {
  const { data, error } = await supabase
    .from("work_domains")
    .select("*")
    .eq("project_id", projectId)
    .order("sort_order").order("id");
  if (error) throw error;
  return (data ?? []).map(mapWorkDomainRowToWorkDomain);
}

export async function createWorkDomain(
  supabase: Client,
  projectId: string,
  label: string,
  sortOrder: number
): Promise<WorkDomain> {
  const { data, error } = await supabase
    .from("work_domains")
    .insert({ project_id: projectId, label, sort_order: sortOrder })
    .select("*")
    .single();
  throwWorkDomainWriteError(error);
  return mapWorkDomainRowToWorkDomain(data);
}

/**
 * INSERT 응답이 네트워크 오류 등으로 애매할 때, 실제로 저장됐는지 확인하기 위한 조회.
 * (project_id, label) unique index를 그대로 활용한다.
 */
export async function findWorkDomainByLabel(
  supabase: Client,
  projectId: string,
  label: string
): Promise<WorkDomain | null> {
  const { data, error } = await supabase
    .from("work_domains")
    .select("*")
    .eq("project_id", projectId)
    .eq("label", label)
    .maybeSingle();
  if (error) throw error;
  return data ? mapWorkDomainRowToWorkDomain(data) : null;
}

export async function deleteWorkDomain(supabase: Client, projectId: string, domainId: string): Promise<void> {
  const { error } = await supabase.from("work_domains").delete().eq("project_id", projectId).eq("id", domainId).select("id").single();
  if (error) throw error;
}

export async function reorderWorkDomains(supabase: Client, projectId: string, domains: WorkDomain[]) {
  const { data, error } = await supabase.rpc("reorder_work_domains", {
    p_project: projectId,
    p_ids: domains.map(row => row.id),
    p_versions: domains.map(row => {
      if (!row.updatedAt) throw new Error("업무 영역을 다시 불러와 주세요.");
      return row.updatedAt;
    }),
  });
  if (error) throw new Error(error.message);
  return data.map(mapWorkDomainRowToWorkDomain);
}
