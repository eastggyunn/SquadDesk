import type { SupabaseClient } from "@supabase/supabase-js";
import type { Assignee, Bug, Task } from "@/lib/types";
import { compareIsoTimestamps } from "@/lib/format";
import type { AttachmentRow, BugRow, Database, TaskRow } from "../schema";
import { mapUserRowToAssignee, UNKNOWN_USER } from "../mappers";

import { fetchUsersById } from "./users";

type Client = SupabaseClient<Database>;

export type ActivityKind = "task" | "bug" | "asset" | "chat";

export interface ActivityEntry {
  id: string;
  kind: ActivityKind;
  summary: string;
  author: Assignee;
  createdAt: string;
}

export interface DashboardMetrics {
  total: number;
  done: number;
  myOpenTasks: number;
  openCriticalBugs: number;
}

export interface DashboardSnapshot {
  metrics: DashboardMetrics;
  tasks: Pick<Task, "id" | "title" | "priority" | "dueDate">[];
  bugs: Pick<Bug, "id" | "title" | "severity" | "location">[];
  activity: ActivityEntry[];
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export async function loadDashboardSnapshot(
  supabase: Client,
  projectId: string,
  userId: string | null,
  activityLimit: number
): Promise<DashboardSnapshot> {
  const taskCount = () => supabase.from("tasks").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  const [total, done, mine, tasks, critical, bugs, recentTasks, recentBugs] = await Promise.all([
    taskCount(),
    taskCount().eq("status", "Done"),
    userId ? taskCount().eq("assignee_id", userId).neq("status", "Done") : { count: 0, error: null },
    userId ? supabase.from("tasks").select("id,title,priority,due_date").eq("project_id", projectId)
      .eq("assignee_id", userId).neq("status", "Done").order("priority").order("created_at").order("id").limit(4)
      : { data: [], error: null },
    supabase.from("bugs").select("id", { count: "exact", head: true }).eq("project_id", projectId)
      .in("severity", ["Blocker", "High"]).in("status", ["Open", "In Progress"]),
    supabase.from("bugs").select("id,title,severity,location").eq("project_id", projectId)
      .in("severity", ["Blocker", "High"]).in("status", ["Open", "In Progress"])
      .order("severity", { ascending: false }).order("created_at", { ascending: false }).order("id").limit(8),
    supabase.from("tasks").select("id,title,reporter_id,created_at").eq("project_id", projectId)
      .order("created_at", { ascending: false }).order("id").limit(activityLimit),
    supabase.from("bugs").select("id,title,reporter_id,created_at").eq("project_id", projectId)
      .order("created_at", { ascending: false }).order("id").limit(activityLimit),
  ]);
  for (const result of [total, done, mine, tasks, critical, bugs, recentTasks, recentBugs]) {
    if (result.error) throw result.error;
  }
  return {
    metrics: { total: total.count ?? 0, done: done.count ?? 0, myOpenTasks: mine.count ?? 0, openCriticalBugs: critical.count ?? 0 },
    tasks: (tasks.data ?? []).map(({ id, title, priority, due_date }) => ({ id, title, priority, dueDate: due_date ?? undefined })),
    bugs: bugs.data ?? [],
    activity: await buildActivityEntries(supabase, projectId, recentTasks.data ?? [], recentBugs.data ?? [], activityLimit),
  };
}

/**
 * 작업·버그(이미 조회된 raw row)에 에셋 동기화·채팅 메시지를 더해 최신순으로 합친다.
 * 프로젝트별 최신 채팅과 에셋 동기화를 읽고, 해당 첨부·작성자·카테고리만 묶어 조회한다.
 */
async function buildActivityEntries(
  supabase: Client,
  projectId: string,
  recentTaskRows: Pick<TaskRow, "id" | "title" | "reporter_id" | "created_at">[],
  recentBugRows: Pick<BugRow, "id" | "title" | "reporter_id" | "created_at">[],
  limit: number
): Promise<ActivityEntry[]> {
  const [chatResult, syncResult] = await Promise.all([
    supabase
      .from("chat_messages")
      .select("id,content,sender_id,created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(limit),
    supabase.from("asset_syncs").select("id,category_id,attachment_id,created_at")
      .eq("project_id", projectId).order("created_at", { ascending: false }).order("id").limit(limit),
  ]);
  if (chatResult.error) throw chatResult.error;
  if (syncResult.error) throw syncResult.error;
  const chatRows = chatResult.data ?? [];
  const syncRows = syncResult.data ?? [];

  const attachmentIds = Array.from(new Set(syncRows.map((row) => row.attachment_id)));
  const categoryIds = Array.from(new Set(syncRows.map((row) => row.category_id)));
  let attachmentsById = new Map<string, Pick<AttachmentRow, "id" | "original_filename" | "uploaded_by">>();
  let categoryLabelById = new Map<string, string>();
  if (syncRows.length) {
    const [attachments, categories] = await Promise.all([
      supabase.from("attachments").select("id,original_filename,uploaded_by").in("id", attachmentIds),
      supabase.from("asset_categories").select("id,label").in("id", categoryIds),
    ]);
    if (attachments.error) throw attachments.error;
    if (categories.error) throw categories.error;
    attachmentsById = new Map(attachments.data.map((row) => [row.id, row]));
    categoryLabelById = new Map(categories.data.map((row) => [row.id, row.label]));
  }

  const authorIds = Array.from(
    new Set(
      [
        ...recentTaskRows.map((row) => row.reporter_id),
        ...recentBugRows.map((row) => row.reporter_id),
        ...chatRows.map((row) => row.sender_id),
        ...Array.from(attachmentsById.values()).map((row) => row.uploaded_by),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const usersById = await fetchUsersById(supabase, projectId, authorIds);

  const author = (userId: string | null) => mapUserRowToAssignee(userId ? usersById.get(userId) : null, UNKNOWN_USER);

  const entries: ActivityEntry[] = [
    ...recentTaskRows.map((row) => ({
      id: `task:${row.id}`,
      kind: "task" as const,
      summary: `${row.title} 작업 등록`,
      author: author(row.reporter_id),
      createdAt: row.created_at,
    })),
    ...recentBugRows.map((row) => ({
      id: `bug:${row.id}`,
      kind: "bug" as const,
      summary: `${row.title} 버그 등록`,
      author: author(row.reporter_id),
      createdAt: row.created_at,
    })),
    ...chatRows.map((row) => ({
      id: `chat:${row.id}`,
      kind: "chat" as const,
      // 첨부만 보낸 메시지는 본문이 비어 있다 — "메시지:" 뒤가 빈 항목으로 보이지 않게 한다.
      summary: row.content.trim() ? `메시지: ${truncate(row.content, 60)}` : "첨부파일 전송",
      author: author(row.sender_id),
      createdAt: row.created_at,
    })),
    ...syncRows.map((row) => {
      const attachment = attachmentsById.get(row.attachment_id);
      const categoryLabel = categoryLabelById.get(row.category_id) ?? "카테고리";
      return {
        id: `asset:${row.id}`,
        kind: "asset" as const,
        summary: `${categoryLabel}에 ${attachment?.original_filename ?? "파일"} 동기화`,
        author: author(attachment?.uploaded_by ?? null),
        createdAt: row.created_at,
      };
    }),
  ];

  return entries.sort((a, b) => compareIsoTimestamps(b.createdAt, a.createdAt)).slice(0, limit);
}
