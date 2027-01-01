import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { taskFields } from "@/lib/supabase/repositories/tasks";
import { bugFields } from "@/lib/supabase/repositories/bugs";
import { mapAttachmentRowToAttachment } from "@/lib/supabase/mappers";
import { matchesSavedFields } from "@/lib/supabase/repositories/save-retry";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useDocumentsStore } from "@/lib/store/documents-store";
import { useChatStore, GENERAL_CHANNEL_ID } from "@/lib/store/chat-store";
import { MOCK_MESSAGES } from "@/lib/mock-messages";
import type { Entry, WorkEntry } from "./store";

export type Review = {
  status: "ready" | "changed" | "missing" | "offline" | "complete" | "denied";
  latest?: string;
  mine?: string;
  work?: WorkEntry;
};

// 제목·본문이 같아도 상태, 일정, 담당자 등의 변경을 확인할 수 있게 한다.
const fieldNames: Record<string, string> = {
  title: "제목", description: "설명", status: "상태", assignee_id: "담당자 ID", priority: "우선순위",
  start_date: "시작일", due_date: "마감일", domain_id: "업무 영역 ID", sprint_id: "스프린트 ID",
  qa_checks: "QA 항목", severity: "심각도", location: "발생 위치", reproduction_steps: "재현 단계",
  console_log: "콘솔 로그", task_id: "작업 ID", found_build_id: "발견 빌드 ID", fixed_build_id: "수정 빌드 ID",
};

function describe(fields: Record<string, unknown>, row: Record<string, unknown> = fields) {
  return Object.keys(fields).map(key => {
    const value = row[key];
    const text = Array.isArray(value) ? value.map(v => (v.done ? "✓ " : "· ") + v.label).join(", ") : value;
    return fieldNames[key] + "  " + (text || "—");
  }).join("\n");
}

function documentReview(item: Extract<Entry, { kind: "document" }>, doc?: { updatedAt: string; title: string; body: string } | null): Review {
  if (!doc) return { status: "missing" };
  const { base, content } = item.draft;
  if (doc.body === content.body && doc.title === (content.title.trim() || "제목 없는 문서")) return { status: "complete" };
  return base.updatedAt === doc.updatedAt ? { status: "ready" } :
    { status: "changed", latest: [doc.title, doc.body].join("\n") };
}

export async function checkRecovery(item: Entry): Promise<Review> {
  if (!isSupabaseConfigured()) {
    if (item.user !== "demo" || item.project !== "demo") return { status: "denied" };
    if (item.kind === "document") return documentReview(item, useDocumentsStore.getState().documents.find(d => d.id === item.target));
    const { channels, messages } = useChatStore.getState();
    if (item.kind !== "chat" || !channels.some(c => c.id === item.target)) return { status: "missing" };
    const rows = messages[item.target] ?? (item.target === GENERAL_CHANNEL_ID ? MOCK_MESSAGES : []);
    return { status: item.thread && !rows.some(m => m.id === item.thread) ? "missing" : "ready" };
  }
  const db = getBrowserSupabaseClient();
  const access = await db.from("project_members").select("project_id")
    .eq("project_id", item.project).eq("user_id", item.user).maybeSingle();
  if (access.error) throw access.error;
  if (!access.data) {
    const { data, error } = await db.auth.getUser();
    // 만료된 세션으로 권한을 판단해 기록을 지우지 않는다.
    return { status: !error && data.user?.id === item.user ? "denied" : "offline" };
  }

  if (item.kind === "document") {
    const { data, error } = await db.from("documents").select("title,body,updated_at")
      .eq("project_id", item.project).eq("id", item.target).maybeSingle();
    if (error) throw error;
    return documentReview(item, data && { ...data, updatedAt: data.updated_at });
  }
  if (item.kind === "chat" || item.kind === "upload") {
    const channel = await db.from("chat_channels").select("id").eq("project_id", item.project)
      .eq("id", item.target).is("archived_at", null).maybeSingle();
    if (channel.error) throw channel.error;
    if (!channel.data) return { status: "missing" };
    const id = item.kind === "chat" ? item.thread : item.message;
    if (id) {
      let query = db.from("chat_messages").select("id").eq("project_id", item.project)
        .eq("channel_id", item.target).eq("id", id);
      query = item.kind === "chat" ? query.is("thread_id", null) : query.eq("sender_id", item.user);
      const message = await query.maybeSingle();
      if (message.error) throw message.error;
      if (!message.data) return { status: "missing" };
    }
    if (item.kind === "upload") {
      const file = await db.from("attachments").select("id").eq("project_id", item.project)
        .eq("target_type", "chat_message").eq("target_id", item.message).eq("id", item.files[0].id).maybeSingle();
      if (file.error) throw file.error;
      if (file.data) return { status: "complete" };
    }
    return { status: "ready" };
  }

  const target = item.target ?? item.createId;
  if (!target) return { status: "missing" };
  const { data, error } = await db.from(item.kind === "task" ? "tasks" : "bugs").select("*")
    .eq("project_id", item.project).eq("id", target).maybeSingle();
  if (error) throw error;
  const fields = item.kind === "task" ? taskFields(item.input) : bugFields(item.input);
  if (!data) return item.target ? { status: "missing", mine: describe(fields) } : { status: "ready", work: item };

  const same = matchesSavedFields(data, fields);
  if ((!item.target && data.reporter_id !== item.user) || (data.updated_at !== item.version && !same)) {
    return { status: "changed", mine: describe(fields), latest: describe(fields, data) };
  }
  const result = await db.from("attachments").select("*").eq("project_id", item.project)
    .eq("target_type", item.kind).eq("target_id", target);
  if (result.error) throw result.error;
  const server = new Map(result.data.map(row => [row.id, mapAttachmentRowToAttachment(row)]));
  const files = item.files.filter(f => !server.has(f.id));
  const attachments = item.input.attachments.map(a => server.get(a.id) ?? a);
  // A previously completed file that disappeared is a change, not an empty link.
  if (attachments.some(a => !server.has(a.id) && !a.url && !files.some(f => f.id === a.id))) {
    return { status: "changed", latest: data.title + "\n첨부 목록이 변경되었습니다." };
  }
  const work = { ...item, target, version: data.updated_at, files,
    savedBody: same ? JSON.stringify(fields) : item.savedBody,
    input: { ...item.input, attachments } } as WorkEntry;
  return { status: "ready", work };
}
