import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { Assignee, ChatMessage } from "@/lib/types";
import type { ChatChannel } from "@/lib/store/chat-store";
import { formatChatTimestamp } from "@/lib/format";
import type { ChatMessageRow, Database } from "../schema";
import { mapChatChannelRowToChatChannel, mapChatMessageRowToChatMessage } from "../mappers";
import { listAttachmentsForTargets } from "./attachments";
import { fetchUsersById } from "./users";

type Client = SupabaseClient<Database>;
export type SavedChatMessage = ChatMessage & { createdAt: string };
export const CHAT_PAGE_SIZE = 50;

/** Postgres 유니크 제약 위반(23505) — 같은 프로젝트에 이름이 겹치는 활성 채널이 이미 있을 때. */
const UNIQUE_VIOLATION_CODE = "23505";
const DUPLICATE_CHANNEL_NAME_MESSAGE = "이미 같은 이름의 채널이 있습니다.";

export class DuplicateChannelNameError extends Error {}

function throwChannelWriteError(error: PostgrestError | null): asserts error is null {
  if (!error) return;
  throw error.code === UNIQUE_VIOLATION_CODE
    ? new DuplicateChannelNameError(DUPLICATE_CHANNEL_NAME_MESSAGE)
    : error;
}

export async function listChannels(supabase: Client, projectId: string): Promise<ChatChannel[]> {
  const { data, error } = await supabase
    .from("chat_channels")
    .select("*")
    .eq("project_id", projectId)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(mapChatChannelRowToChatChannel);
}

export async function createChannel(
  supabase: Client,
  projectId: string,
  createdBy: string,
  name: string
): Promise<ChatChannel> {
  const { data, error } = await supabase
    .from("chat_channels")
    .insert({ project_id: projectId, name, created_by: createdBy })
    .select("*")
    .single();
  throwChannelWriteError(error);
  return mapChatChannelRowToChatChannel(data);
}

/**
 * INSERT 응답이 네트워크 오류 등으로 애매할 때, 실제로 저장됐는지 확인하기 위한 조회.
 * 활성(보관되지 않은) 채널 중 같은 이름을 찾는다 — listChannels와 동일한 조건.
 */
export async function findChannelByName(
  supabase: Client,
  projectId: string,
  name: string
): Promise<ChatChannel | null> {
  const { data, error } = await supabase
    .from("chat_channels")
    .select("*")
    .eq("project_id", projectId)
    .eq("name", name)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw error;
  return data ? mapChatChannelRowToChatChannel(data) : null;
}

export async function renameChannel(supabase: Client, projectId: string, channelId: string, name: string): Promise<void> {
  const { error } = await supabase.from("chat_channels").update({ name }).eq("project_id", projectId).eq("id", channelId).select("id").single();
  throwChannelWriteError(error);
}

/** 영구 삭제 대신 보관 처리한다 — 메시지 이력은 그대로 남는다. */
export async function archiveChannel(supabase: Client, projectId: string, channelId: string): Promise<void> {
  const { error } = await supabase
    .from("chat_channels")
    .update({ archived_at: new Date().toISOString() })
    .eq("project_id", projectId).eq("id", channelId).select("id").single();
  if (error) throw error;
}

/**
 * 발신자(users) 행과 첨부파일을 별도 조회해 붙인다 — tasks.ts의 enrichTasks와
 * 같은 이유로 임베디드 select 대신 이 방식을 쓴다(schema.ts가 손으로 쓴 최소
 * 타입이라 Relationships 메타데이터가 없음). listAttachmentsForTargets는
 * attachments.ts가 작업/버그 첨부에도 쓰는 동일한 배치 조회 함수를 재사용한다.
 * 두 조회는 서로 무관하므로 병렬로 실행한다.
 */
async function enrichMessages(supabase: Client, rows: ChatMessageRow[]): Promise<SavedChatMessage[]> {
  if (rows.length === 0) return [];

  const messageIds = rows.map((row) => row.id);

  const [usersById, attachmentsByMessageId] = await Promise.all([
    fetchUsersById(supabase, rows[0].project_id, rows.map((row) => row.sender_id)),
    listAttachmentsForTargets(supabase, "chat_message", messageIds),
  ]);

  return rows.map((row) =>
    mapChatMessageRowToChatMessage({
      ...row,
      sender: row.sender_id ? (usersById.get(row.sender_id) ?? null) : null,
      attachments: attachmentsByMessageId.get(row.id) ?? [],
    })
  );
}

export async function listMessages(
  supabase: Client,
  channelId: string,
  cursor?: { message: SavedChatMessage; direction: "older" | "newer" }
): Promise<SavedChatMessage[]> {
  const ascending = cursor?.direction === "newer";
  let query = supabase
    .from("chat_messages")
    .select("*")
    .eq("channel_id", channelId)
    .order("created_at", { ascending })
    .order("id", { ascending })
    .limit(CHAT_PAGE_SIZE);
  if (cursor) {
    const { createdAt, id } = cursor.message;
    const comparison = ascending ? "gt" : "lt";
    query = query.or(`created_at.${comparison}.${createdAt},and(created_at.eq.${createdAt},id.${comparison}.${id})`);
  }
  const { data, error } = await query;
  if (error) throw error;
  return enrichMessages(supabase, ascending ? data : data.reverse());
}

export async function findMessages(db: Client, channel: string, text: string, thread: string | null, limit: number) {
  const rows: ChatMessageRow[] = [];
  let total = 0;
  while (rows.length <= limit) {
    const size = Math.min(200, limit + 1 - rows.length);
    let query = db.from("chat_messages").select("*", rows.length ? {} : { count: "exact" }).eq("channel_id", channel)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(rows.length, rows.length + size - 1);
    if (thread) query = query.eq("thread_id", thread);
    else query = query.ilike("content", "%" + text.replace(/[\\%_]/g, char => "\\" + char) + "%");
    const { data, error, count } = await query;
    if (error) throw error;
    total = count ?? total;
    rows.push(...data);
    if (data.length < size) break;
  }
  const more = rows.length > limit;
  if (more) rows.pop();
  rows.reverse();
  if (thread) {
    const { data, error } = await db.from("chat_messages").select("*")
      .eq("channel_id", channel).eq("id", thread).is("thread_id", null).maybeSingle();
    if (error) throw error;
    if (!data) return { messages: [], more: false, total: 0 };
    rows.unshift(data);
    total++;
  }
  const messages: SavedChatMessage[] = [];
  for (let i = 0; i < rows.length; i += CHAT_PAGE_SIZE) {
    messages.push(...await enrichMessages(db, rows.slice(i, i + CHAT_PAGE_SIZE)));
  }
  return { messages, more, total };
}

export async function refreshMessages(supabase: Client, channelId: string, ids: string[]): Promise<SavedChatMessage[]> {
  const { data, error } = await supabase.from("chat_messages").select("*").eq("channel_id", channelId).in("id", ids);
  if (error) throw error;
  return enrichMessages(supabase, data);
}

/** 메시지 이벤트가 도착할 때 이미 저장된 첨부도 함께 읽는다. */
export async function enrichMessageRow(supabase: Client, row: ChatMessageRow): Promise<SavedChatMessage> {
  const [message] = await enrichMessages(supabase, [row]);
  return message;
}

/**
 * 메시지를 저장한다. 발신자는 항상 현재 로그인 사용자이므로, 방금 저장한 값을
 * 다시 조회하는 대신 호출부가 이미 알고 있는 Assignee를 그대로 합성해 반환한다
 * (전송 즉시 로컬에 낙관적으로 반영하기 위한 왕복 절약).
 */
export async function sendMessage(
  supabase: Client,
  projectId: string,
  channelId: string,
  senderId: string,
  senderAssignee: Assignee,
  content: string,
  mentionedUserIds: string[] = [],
  threadId?: string,
  requestId: string = crypto.randomUUID()
): Promise<SavedChatMessage> {
  const result = await supabase
    .from("chat_messages")
    .insert({
      id: requestId,
      project_id: projectId,
      channel_id: channelId,
      sender_id: senderId,
      content,
      // 00000000000028 트리거가 이 id들 중 프로젝트 멤버에게만 chat_mention 알림을 만든다.
      mentioned_user_ids: mentionedUserIds,
      thread_id: threadId ?? null,
    })
    .select("*")
    .single();
  // 응답 유실 뒤 같은 요청을 재전송한 경우 본인이 보낸 동일한 행만 복구한다.
  if (result.error && result.error.code !== "23505") throw result.error;
  const data = result.data ?? (await supabase.from("chat_messages").select("*")
    .eq("project_id", projectId).eq("channel_id", channelId).eq("sender_id", senderId)
    .eq("id", requestId).single()).data;
  if (!data || data.content !== content || data.thread_id !== (threadId ?? null) ||
      JSON.stringify(data.mentioned_user_ids ?? []) !== JSON.stringify(mentionedUserIds))
    throw new Error("전송 결과를 확인하지 못했습니다. 다시 시도해 주세요.");

  return {
    id: data.id,
    author: senderAssignee,
    threadId: data.thread_id ?? undefined,
    content: data.content,
    timestamp: formatChatTimestamp(new Date(data.created_at)),
    createdAt: data.created_at,
    senderId,
  };
}

/** 메시지 삭제가 커밋되면 첨부 정리 큐도 함께 확정된다(47번 마이그레이션). */
export async function deleteMessage(supabase: Client, projectId: string, channelId: string, messageId: string): Promise<void> {
  const { data, error } = await supabase.from("chat_messages").delete().eq("project_id", projectId).eq("channel_id", channelId).eq("id", messageId).select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("메시지를 삭제할 수 없습니다. 본인 메시지인지, 보관된 프로젝트가 아닌지 확인해주세요.");
  }
}
