import { matchesSavedFields } from "./save-retry";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Attachment, Bug, BugSeverity, BugStatus } from "@/lib/types";
import { compareIsoTimestamps } from "@/lib/format";
import type { BugRow, Database } from "../schema";
import { mapBugRowToBug } from "../mappers";
import { listAttachmentsForTargets, syncAttachments, type SavedAttachmentTarget } from "./attachments";

import { fetchUsersById } from "./users";

type Client = SupabaseClient<Database>;

/**
 * 보고자(users) 행을 별도 조회해 붙인다 — tasks.ts의 enrichTasks와 같은 이유(임베디드 select 대신 2회 조회).
 * export하는 이유도 enrichTasks와 같다: 대시보드 읽기 훅이 bugs를 다시 조회하지 않고 이미 받아온
 * raw row를 이 함수로 직접 enrich하기 위해서다.
 */
export async function enrichBugs(supabase: Client, rows: BugRow[]): Promise<Bug[]> {
  if (rows.length === 0) return [];

  const [usersById, attachmentsByBugId] = await Promise.all([
    fetchUsersById(supabase, rows[0].project_id, rows.flatMap(row => [row.reporter_id, row.assignee_id])),
    listAttachmentsForTargets(
      supabase,
      "bug",
      rows.map((row) => row.id)
    ),
  ]);

  return rows.map((row) =>
    mapBugRowToBug({
      ...row,
      assignee: row.assignee_id ? usersById.get(row.assignee_id) ?? null : null,
      reporter: row.reporter_id ? (usersById.get(row.reporter_id) ?? null) : null,
      attachments: attachmentsByBugId.get(row.id) ?? [],
    })
  );
}

export async function listBugs(supabase: Client, projectId: string): Promise<Bug[]> {
  const pageSize = 100;
  const pages: { row: BugRow; item: Bug }[] = [];
  let afterId: string | undefined;
  for (;;) {
    let query = supabase.from("bugs").select("*").eq("project_id", projectId).order("id").limit(pageSize);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query;
    if (error) throw error;
    const items = await enrichBugs(supabase, data);
    pages.push(...data.map((row, index) => ({ row, item: items[index] })));
    if (data.length < pageSize) break;
    afterId = data[data.length - 1].id;
  }
  return pages.sort(({ row: a }, { row: b }) => compareIsoTimestamps(b.created_at, a.created_at) || a.id.localeCompare(b.id))
    .map(({ item }) => item);
}

/** 아직 처리되지 않은(Open / In Progress) 버그 수만 센다 — 행은 받아오지 않는다. */
export async function countOpenBugs(supabase: Client, projectId: string): Promise<number> {
  const { count, error } = await supabase
    .from("bugs")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .in("status", ["Open", "In Progress"]);
  if (error) throw error;
  return count ?? 0;
}

export interface BugWriteInput {
  assigneeId?: string;
  title: string;
  severity: BugSeverity;
  location: string;
  status: BugStatus;
  reproductionSteps: string;
  consoleLog: string;
  taskId?: string;
  foundBuildId?: string;
  fixedBuildId?: string;
  attachments: Attachment[];
}

export function bugFields(input: BugWriteInput) {
  return {
    title: input.title,
    assignee_id: input.assigneeId || null,
    severity: input.severity,
    location: input.location,
    status: input.status,
    reproduction_steps: input.reproductionSteps || null,
    console_log: input.consoleLog || null,
    task_id: input.taskId || null,
    found_build_id: input.foundBuildId || null,
    fixed_build_id: input.fixedBuildId || null,
  };
}

export async function saveBug(
  supabase: Client,
  projectId: string,
  currentUserId: string,
  input: BugWriteInput,
  pendingFiles: Map<string, File>,
  saved: SavedAttachmentTarget
): Promise<void> {
  const fields = bugFields(input);
  const body = JSON.stringify(fields);
  async function confirmSave(id: string, creating: boolean) {
    const { data, error } = await supabase.from("bugs").select("*")
      .eq("project_id", projectId).eq("id", id).maybeSingle();
    if (error) throw new Error("저장 결과를 확인할 수 없습니다. 다시 시도해주세요.");
    if (!data || (creating && data.reporter_id !== currentUserId) || !matchesSavedFields(data, fields)) {
      throw new Error("다른 사용자가 변경했거나 삭제했습니다. 입력 내용을 복사한 후 새로고침해주세요.");
    }
    return data;
  }
  if (!saved.id) {
    const { data, error } = await supabase.from("bugs")
      .upsert({ ...fields, id: saved.createId ??= crypto.randomUUID(), project_id: projectId, reporter_id: currentUserId },
        { onConflict: "id", ignoreDuplicates: true })
      .select("id, updated_at").maybeSingle();
    if (error) throw error;
    const created = data ?? await confirmSave(saved.createId!, true);
    saved.id = created.id;
    saved.updatedAt = created.updated_at;
    saved.body = body;
  }
  if (saved.body !== body) {
    if (!saved.updatedAt) throw new Error("새로고침 후 다시 열어주세요.");
    const { data, error } = await supabase.from("bugs").update(fields)
      .eq("project_id", projectId).eq("id", saved.id)
      .eq("updated_at", saved.updatedAt).select("updated_at").maybeSingle();
    if (error) throw error;
    saved.updatedAt = (data ?? await confirmSave(saved.id, false)).updated_at;
    saved.body = body;
  }

  saved.progressed = true;
  saved.progress?.();
  await syncAttachments(
    supabase,
    { projectId, targetType: "bug", targetId: saved.id, uploadedBy: currentUserId },
    input.attachments,
    pendingFiles,
    saved.knownAttachments,
    saved.progress
  );
}

export async function deleteBug(supabase: Client, projectId: string, id: string, updatedAt?: string): Promise<void> {
  if (!updatedAt) throw new Error("새로고침 후 다시 시도해주세요.");
  const { data, error } = await supabase.from("bugs").delete()
    .eq("project_id", projectId).eq("id", id).eq("updated_at", updatedAt).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("변경되었거나 삭제된 항목입니다. 새로고침해주세요.");
}

export async function setBugStatus(supabase: Client, projectId: string, id: string, status: BugStatus, updatedAt?: string): Promise<void> {
  if (!updatedAt) throw new Error("새로고침 후 다시 시도해주세요.");
  const { data, error } = await supabase.from("bugs").update({ status })
    .eq("project_id", projectId).eq("id", id).eq("updated_at", updatedAt).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("변경되었거나 삭제된 항목입니다. 새로고침해주세요.");
}
