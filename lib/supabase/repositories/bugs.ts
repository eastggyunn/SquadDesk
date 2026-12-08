import type { SupabaseClient } from "@supabase/supabase-js";
import type { Attachment, Bug, BugSeverity, BugStatus } from "@/lib/types";
import { compareIsoTimestamps } from "@/lib/format";
import type { BugRow, Database } from "../schema";
import { mapBugRowToBug } from "../mappers";
import { deleteAttachmentsForTarget, listAttachmentsForTargets, syncAttachments, type SavedAttachmentTarget } from "./attachments";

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
    fetchUsersById(supabase, rows[0].project_id, rows.map((row) => row.reporter_id)),
    listAttachmentsForTargets(
      supabase,
      "bug",
      rows.map((row) => row.id)
    ),
  ]);

  return rows.map((row) =>
    mapBugRowToBug({
      ...row,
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
  title: string;
  severity: BugSeverity;
  location: string;
  status: BugStatus;
  reproductionSteps: string;
  consoleLog: string;
  taskId?: string;
  attachments: Attachment[];
}

export async function saveBug(
  supabase: Client,
  projectId: string,
  currentUserId: string,
  input: BugWriteInput,
  pendingFiles: Map<string, File>,
  saved: SavedAttachmentTarget
): Promise<void> {
  const fields = {
    title: input.title,
    severity: input.severity,
    location: input.location,
    status: input.status,
    reproduction_steps: input.reproductionSteps || null,
    console_log: input.consoleLog || null,
    task_id: input.taskId || null,
  };
  const body = JSON.stringify(fields);
  if (!saved.id) {
    const { data, error } = await supabase.from("bugs")
      .upsert({ ...fields, id: saved.createId ??= crypto.randomUUID(), project_id: projectId, reporter_id: currentUserId },
        { onConflict: "id", ignoreDuplicates: true })
      .select("id").maybeSingle();
    if (error) throw error;
    saved.id = data?.id ?? saved.createId;
    if (data) saved.body = body;
  }
  if (saved.body !== body) {
    const { error } = await supabase.from("bugs").update(fields)
      .eq("project_id", projectId).eq("id", saved.id).select("id").single();
    if (error) throw error;
    saved.body = body;
  }

  await syncAttachments(
    supabase,
    { projectId, targetType: "bug", targetId: saved.id, uploadedBy: currentUserId },
    input.attachments,
    pendingFiles,
    saved.knownAttachments
  );
}

export async function deleteBug(supabase: Client, projectId: string, id: string): Promise<void> {
  await deleteAttachmentsForTarget(supabase, "bug", id, projectId);
  const { error } = await supabase.from("bugs").delete()
    .eq("project_id", projectId).eq("id", id).select("id").single();
  if (error) throw error;
}

export async function setBugStatus(supabase: Client, projectId: string, id: string, status: BugStatus): Promise<void> {
  const { error } = await supabase.from("bugs").update({ status })
    .eq("project_id", projectId).eq("id", id).select("id").single();
  if (error) throw error;
}
