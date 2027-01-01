import { matchesSavedFields } from "./save-retry";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Attachment, Task, TaskPriority, TaskStatus } from "@/lib/types";
import { compareIsoTimestamps } from "@/lib/format";
import type { Database, TaskRow } from "../schema";
import { mapTaskRowToTask } from "../mappers";
import { listAttachmentsForTargets, syncAttachments, type SavedAttachmentTarget } from "./attachments";

import { fetchUsersById } from "./users";

type Client = SupabaseClient<Database>;

/**
 * 담당자(users) 행을 별도 조회해 붙인다. 임베디드 select(`tasks.select("*, assignee:users(*)")`)
 * 대신 이 방식을 쓰는 이유는 lib/supabase/schema.ts가 손으로 쓴 최소 타입이라
 * PostgREST 임베딩에 필요한 Relationships 메타데이터가 없기 때문이다 — 팀/작업
 * 규모가 작아 2회 조회 비용은 무시할 만하다.
 *
 * export하는 이유: 대시보드 읽기 훅(lib/supabase/repositories/dashboard.ts)이 tasks
 * 테이블을 이 파일과 별개로 다시 조회하지 않도록, 자신이 이미 받아온 raw row를 이
 * 함수로 직접 enrich한다 — listTasks()를 또 호출하면 같은 project_id로 tasks를
 * 두 번 조회하게 된다.
 */
export async function enrichTasks(supabase: Client, rows: TaskRow[]): Promise<Task[]> {
  if (rows.length === 0) return [];

  const [usersById, attachmentsByTaskId] = await Promise.all([
    fetchUsersById(supabase, rows[0].project_id, rows.map((row) => row.assignee_id)),
    listAttachmentsForTargets(
      supabase,
      "task",
      rows.map((row) => row.id)
    ),
  ]);

  return rows.map((row) =>
    mapTaskRowToTask({
      ...row,
      assignee: row.assignee_id ? (usersById.get(row.assignee_id) ?? null) : null,
      attachments: attachmentsByTaskId.get(row.id) ?? [],
    })
  );
}

export async function listTasks(supabase: Client, projectId: string): Promise<Task[]> {
  const pageSize = 100;
  const pages: { row: TaskRow; item: Task }[] = [];
  let afterId: string | undefined;
  for (;;) {
    let query = supabase.from("tasks").select("*").eq("project_id", projectId).order("id").limit(pageSize);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query;
    if (error) throw error;
    const items = await enrichTasks(supabase, data);
    pages.push(...data.map((row, index) => ({ row, item: items[index] })));
    if (data.length < pageSize) break;
    afterId = data[data.length - 1].id;
  }
  return pages.sort(({ row: a }, { row: b }) => compareIsoTimestamps(a.created_at, b.created_at) || a.id.localeCompare(b.id))
    .map(({ item }) => item);
}

export interface TaskWriteInput {
  qaChecks?: Task["qaChecks"];
  title: string;
  description?: string;
  status: TaskStatus;
  assigneeId: string;
  priority: TaskPriority;
  startDate?: string;
  dueDate?: string;
  domainId?: string;
  sprintId?: string;
  attachments: Attachment[];
}

export function taskFields(input: TaskWriteInput) {
  return {
    title: input.title,
    description: input.description || null,
    status: input.status,
    assignee_id: input.assigneeId || null,
    priority: input.priority,
    qa_checks: input.qaChecks ?? [],
    start_date: input.startDate || null,
    due_date: input.dueDate || null,
    domain_id: input.domainId || null,
    sprint_id: input.sprintId || null,
  };
}

export async function saveTask(
  supabase: Client,
  projectId: string,
  currentUserId: string,
  input: TaskWriteInput,
  pendingFiles: Map<string, File>,
  saved: SavedAttachmentTarget
): Promise<void> {
  const fields = taskFields(input);
  const body = JSON.stringify(fields);
  async function confirmSave(id: string, creating: boolean) {
    const { data, error } = await supabase.from("tasks").select("*")
      .eq("project_id", projectId).eq("id", id).maybeSingle();
    if (error) throw new Error("저장 결과를 확인할 수 없습니다. 다시 시도해주세요.");
    if (!data || (creating && data.reporter_id !== currentUserId) || !matchesSavedFields(data, fields)) {
      throw new Error("다른 사용자가 변경했거나 삭제했습니다. 입력 내용을 복사한 후 새로고침해주세요.");
    }
    return data;
  }
  if (!saved.id) {
    const { data, error } = await supabase.from("tasks")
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
    const { data, error } = await supabase.from("tasks").update(fields)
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
    { projectId, targetType: "task", targetId: saved.id, uploadedBy: currentUserId },
    input.attachments,
    pendingFiles,
    saved.knownAttachments,
    saved.progress
  );
}

export async function deleteTask(supabase: Client, projectId: string, id: string, updatedAt?: string): Promise<void> {
  if (!updatedAt) throw new Error("새로고침 후 다시 시도해주세요.");
  const { data, error } = await supabase.from("tasks").delete()
    .eq("project_id", projectId).eq("id", id).eq("updated_at", updatedAt).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("변경되었거나 삭제된 항목입니다. 새로고침해주세요.");
}

export async function moveTaskStatus(supabase: Client, projectId: string, id: string, status: TaskStatus, updatedAt?: string): Promise<void> {
  if (!updatedAt) throw new Error("새로고침 후 다시 시도해주세요.");
  const { data, error } = await supabase.from("tasks").update({ status })
    .eq("project_id", projectId).eq("id", id).eq("updated_at", updatedAt).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("변경되었거나 삭제된 항목입니다. 새로고침해주세요.");
}
