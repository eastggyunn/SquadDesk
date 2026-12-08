import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { Sprint } from "@/lib/types";
import type { Database } from "../schema";
import { mapSprintRowToSprint } from "../mappers";

type Client = SupabaseClient<Database>;

/** Postgres 유니크 제약 위반(23505) — 같은 프로젝트에 이름이 겹치는 스프린트가 이미 있을 때. */
const UNIQUE_VIOLATION_CODE = "23505";

export interface SprintWriteInput {
  name: string;
  /** 기간 미정이면 둘 다 null. */
  startDate: string | null;
  endDate: string | null;
}

function throwSprintWriteError(error: PostgrestError | null): asserts error is null {
  if (!error) return;
  throw error.code === UNIQUE_VIOLATION_CODE ? new Error("이미 같은 이름의 스프린트가 있습니다.") : error;
}

export async function listSprints(supabase: Client, projectId: string): Promise<Sprint[]> {
  const { data, error } = await supabase
    .from("sprints")
    .select("*")
    .eq("project_id", projectId)
    .order("start_date", { ascending: true, nullsFirst: false })
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(mapSprintRowToSprint);
}

export async function createSprint(supabase: Client, projectId: string, input: SprintWriteInput): Promise<Sprint> {
  const { data, error } = await supabase
    .from("sprints")
    .insert({ project_id: projectId, name: input.name, start_date: input.startDate, end_date: input.endDate })
    .select("*")
    .single();
  throwSprintWriteError(error);
  return mapSprintRowToSprint(data);
}

export async function updateSprint(supabase: Client, projectId: string, sprintId: string, input: SprintWriteInput): Promise<Sprint> {
  const { data, error } = await supabase
    .from("sprints")
    .update({ name: input.name, start_date: input.startDate, end_date: input.endDate })
    .eq("project_id", projectId)
    .eq("id", sprintId)
    .select("*")
    .single();
  throwSprintWriteError(error);
  return mapSprintRowToSprint(data);
}

/** 일정 일괄 이동 — DB 함수 shift_sprints(32번)가 한 트랜잭션으로 옮기고, 옮긴 스프린트를 돌려준다. */
export async function shiftSprints(
  supabase: Client,
  fromSprintId: string,
  days: number,
  withTasks: boolean
): Promise<Sprint[]> {
  const { data, error } = await supabase.rpc("shift_sprints", {
    p_from_sprint_id: fromSprintId,
    p_days: days,
    p_with_tasks: withTasks,
  });
  if (error) throw error;
  return (data ?? []).map(mapSprintRowToSprint);
}

/** 스프린트를 지우면 DB의 on delete set null로 소속 작업은 백로그가 된다. */
export async function deleteSprint(supabase: Client, projectId: string, sprintId: string): Promise<void> {
  const { error } = await supabase.from("sprints").delete().eq("project_id", projectId).eq("id", sprintId).select("id").single();
  if (error) throw error;
}
