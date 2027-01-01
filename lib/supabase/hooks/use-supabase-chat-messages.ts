"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Assignee, ChatMessage } from "@/lib/types";
import type { ChatMessageRow } from "@/lib/supabase/schema";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { withAbortSignal } from "@/lib/supabase/abortable-client";
import * as chatRepo from "@/lib/supabase/repositories/chat";
import type { SavedChatMessage } from "@/lib/supabase/repositories/chat";
import { compareIsoTimestamps } from "@/lib/format";

/** 메시지 목록 조회가 이 시간 안에 끝나지 않으면 끊고 「다시 시도」를 보여 준다 — 무한 로딩 대신. */
const LOAD_TIMEOUT_MS = 12_000;

function withoutMessage(rows: SavedChatMessage[], id: string) {
  return rows.filter(row => row.id !== id).map(row => row.threadId === id ? { ...row, threadId: undefined } : row);
}

function mergeMessages(current: SavedChatMessage[], incoming: SavedChatMessage[], deleted: Set<string>) {
  const byId = new Map([...current, ...incoming].map((message) => [message.id, message]));
  return [...byId.values()].filter((message) => !deleted.has(message.id)).sort((a, b) =>
    compareIsoTimestamps(a.createdAt, b.createdAt) || a.id.localeCompare(b.id)
  );
}

interface UseSupabaseChatMessagesResult {
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  realtimeError: string | null;
  /** 채널/프로젝트/로그인 사용자 중 하나라도 없으면 아무 것도 하지 않고 null을 반환한다. */
  sendMessage: (content: string, mentionedUserIds?: string[], threadId?: string, requestId?: string) => Promise<ChatMessage | null>;
  /** 이전 전송이 아직 서버 응답을 기다리는 중이면 true — 호출부는 이 동안 새 전송을 막아야 한다. */
  isSending: boolean;
  retryRealtime: () => void;
  /** 목록을 불러오지 못했을 때(시간 초과 포함) 다시 조회한다. */
  retryLoad: () => void;
  hasOlder: boolean;
  isLoadingOlder: boolean;
  loadOlder: () => Promise<ChatMessage[]>;
  /** 본인 메시지와 그 첨부를 지운다. 실패하면 error에 한국어 사유를 남긴다. */
  deleteMessage: (messageId: string) => Promise<void>;
  /** 삭제 요청이 진행 중인 메시지 id — 호출부는 이 동안 해당 행을 흐리게 보여준다. */
  deletingMessageIds: ReadonlySet<string>;
}

/**
 * 활성 채널의 메시지 조회·전송과 Supabase Realtime(postgres_changes INSERT)
 * 구독을 감싼 훅. 첨부 업로드/재시도/첨부 realtime은
 * use-chat-attachment-uploads.ts가 별도로 책임진다 — 메시지 CRUD와 첨부
 * 업로드는 생명주기(채널 전환 시 정리해야 할 상태)가 서로 다르기 때문이다.
 *
 * channelId가 바뀌면 이전 구독을 정리하고 새로 구독한다. 내가 보낸 메시지는
 * 전송 응답을 받는 즉시 로컬에 반영하므로, 같은 id의 realtime 이벤트가
 * 되돌아와도 ID로 중복을 제거한다. 삭제 이벤트는 기본 키로 반영한다.
 */
export function useSupabaseChatMessages(
  channelId: string | null,
  projectId: string | null,
  currentUserId: string | null,
  currentUserAssignee: Assignee
): UseSupabaseChatMessagesResult {
  const [messages, setMessages] = useState<SavedChatMessage[]>([]);
  // 채널이 있으면 처음부터 "불러오는 중"으로 시작한다 — false로 시작하면 첫 화면이 잠깐 빈 채널로 보이고,
  // ChatRoom이 그 빈 목록을 "처음 불러온 기록"으로 잡아 이후 불러온 지난 메시지가 전부 새 메시지처럼 움직인다.
  const [isLoading, setIsLoading] = useState(Boolean(channelId));
  const [error, setError] = useState<string | null>(null);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [loadToken, setLoadToken] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [deletingMessageIds, setDeletingMessageIds] = useState<ReadonlySet<string>>(() => new Set());
  const deletedIds = useRef(new Set<string>());
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [hasOlder, setHasOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const olderRequest = useRef<AbortController | null>(null);
  const oldestCursor = useRef<SavedChatMessage | undefined>(undefined);
  const hasSubscribed = useRef(false);

  useEffect(() => {
    const deleted = deletedIds.current;
    return () => {
      olderRequest.current?.abort();
      olderRequest.current = null;
      deleted.clear();
      oldestCursor.current = undefined;
      hasSubscribed.current = false;
    };
  }, [channelId]);
  /** setIsSending과 별개로 동기적으로 읽어야 하는 in-flight 가드 — 같은 렌더 틱 안에서
   * 연타된 두 번째 호출도 state 업데이트 반영 전에 즉시 걸러내기 위함이다. */
  const isSendingRef = useRef(false);

  useEffect(() => {
    let ignore = false;

    if (!channelId) {
      setMessages([]);
      setIsLoading(false); // 조회 도중 채널이 사라져도 「불러오는 중」에 멈추지 않게.
      return;
    }

    setIsLoading(true);
    setError(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
    const supabase = withAbortSignal(getBrowserSupabaseClient(), controller.signal);
    chatRepo
      .listMessages(supabase, channelId)
      .then((rows) => {
        if (ignore) return;
        oldestCursor.current = rows[0];
        setHasOlder(rows.length === chatRepo.CHAT_PAGE_SIZE);
        setMessages((prev) => mergeMessages(rows, prev, deletedIds.current));
      })
      .catch((err) => {
        if (ignore) return;
        setError(
          controller.signal.aborted
            ? "메시지를 불러오는 데 너무 오래 걸립니다. 다시 시도해 주세요."
            : err instanceof Error
              ? err.message
              : "메시지를 불러오지 못했습니다."
        );
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!ignore) setIsLoading(false);
      });

    return () => {
      ignore = true;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [channelId, loadToken]);

  async function loadOlder() {
    const cursor = oldestCursor.current;
    if (!channelId || !cursor || !hasOlder || olderRequest.current) return [];
    const controller = new AbortController();
    olderRequest.current = controller;
    const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
    setError(null);
    setIsLoadingOlder(true);
    try {
      const supabase = withAbortSignal(getBrowserSupabaseClient(), controller.signal);
      const rows = await chatRepo.listMessages(supabase, channelId, { message: cursor, direction: "older" });
      if (controller.signal.aborted) return [];
      oldestCursor.current = rows[0] ?? cursor;
      setHasOlder(rows.length === chatRepo.CHAT_PAGE_SIZE);
      setMessages((prev) => mergeMessages(rows, prev, deletedIds.current));
      return rows;
    } catch {
      if (olderRequest.current === controller) setError("이전 메시지를 불러오지 못했습니다. 다시 시도해 주세요.");
      return [];
    } finally {
      clearTimeout(timeout);
      if (olderRequest.current === controller) {
        olderRequest.current = null;
        setIsLoadingOlder(false);
      }
    }
  }

  useEffect(() => {
    if (!channelId) return;
    const activeChannelId = channelId;
    setRealtimeError(null);
    const supabase = getBrowserSupabaseClient();
    let ignore = false;
    let reconnect: AbortController | undefined;

    async function catchUp() {
      reconnect?.abort();
      const controller = new AbortController();
      reconnect = controller;
      const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
      const client = withAbortSignal(supabase, controller.signal);
      const displayed = messagesRef.current;
      try {
        const refreshed: SavedChatMessage[] = [];
        for (let start = 0; start < displayed.length; start += chatRepo.CHAT_PAGE_SIZE) {
          const ids = displayed.slice(start, start + chatRepo.CHAT_PAGE_SIZE).map(({ id }) => id);
          refreshed.push(...await chatRepo.refreshMessages(client, activeChannelId, ids));
        }
        let cursor = displayed.at(-1);
        let page: SavedChatMessage[];
        do {
          page = await chatRepo.listMessages(client, activeChannelId, cursor && { message: cursor, direction: "newer" });
          if (ignore || controller.signal.aborted) return;
          refreshed.push(...page);
          if (!cursor) {
            oldestCursor.current = page[0];
            setHasOlder(page.length === chatRepo.CHAT_PAGE_SIZE);
            break;
          }
          cursor = page.at(-1);
        } while (page.length === chatRepo.CHAT_PAGE_SIZE);
        if (ignore || controller.signal.aborted) return;
        const checkedIds = new Set(displayed.map(({ id }) => id));
        setMessages((prev) => mergeMessages(prev.filter(({ id }) => !checkedIds.has(id)), refreshed, deletedIds.current));
      } catch {
        if (!ignore && reconnect === controller) setRealtimeError("채팅 기록을 동기화하지 못했습니다.");
      } finally {
        clearTimeout(timeout);
      }
    }

    const realtimeChannel = supabase
      .channel(`chat-messages-${channelId}`, { config: { private: true } })
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages", filter: `channel_id=eq.${channelId}` },
        (payload) => {
          const row = payload.new as ChatMessageRow;
          chatRepo.enrichMessageRow(supabase, row).then((message) => {
            if (ignore) return;
            setMessages((prev) => mergeMessages(prev, [message], deletedIds.current));
          }).catch(() => {
            if (!ignore) setRealtimeError("새 메시지를 불러오지 못했습니다.");
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "chat_messages" },
        (payload) => {
          if (ignore) return;
          const deletedId = (payload.old as Partial<ChatMessageRow>).id;
          if (!deletedId) return;
          deletedIds.current.add(deletedId);
          setMessages((prev) => withoutMessage(prev, deletedId));
        }
      )
      .subscribe((status) => {
        if (ignore) return;
        if (process.env.NODE_ENV === "development") performance.mark("chat-messages-" + status);
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeError("실시간 연결에 문제가 발생했습니다.");
        }
        if (status === "SUBSCRIBED") {
          setRealtimeError(null);
          if (hasSubscribed.current || retryToken > 0) void catchUp();
          hasSubscribed.current = true;
        }
      });

    return () => {
      ignore = true;
      reconnect?.abort();
      supabase.removeChannel(realtimeChannel);
    };
  }, [channelId, retryToken]);

  async function sendMessage(content: string, mentionedUserIds: string[] = [], threadId?: string, requestId?: string): Promise<ChatMessage | null> {
    if (!channelId || !projectId || !currentUserId) return null;
    if (isSendingRef.current) return null;

    isSendingRef.current = true;
    setIsSending(true);
    setError(null);
    try {
      const supabase = getBrowserSupabaseClient();
      const message = await chatRepo.sendMessage(
        supabase,
        projectId,
        channelId,
        currentUserId,
        currentUserAssignee,
        content,
        mentionedUserIds,
        threadId,
        requestId
      );
      setMessages((prev) => mergeMessages([message], prev, deletedIds.current));
      return message;
    } catch (err) {
      setError(err instanceof Error ? err.message : "메시지를 보내지 못했습니다.");
      return null;
    } finally {
      isSendingRef.current = false;
      setIsSending(false);
    }
  }

  const deleteMessage = useCallback(async (messageId: string) => {
    if (!projectId || !channelId) return;
    setDeletingMessageIds((prev) => new Set(prev).add(messageId));
    setError(null);
    try {
      await chatRepo.deleteMessage(getBrowserSupabaseClient(), projectId, channelId, messageId);
      deletedIds.current.add(messageId);
      setMessages((prev) => withoutMessage(prev, messageId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "메시지를 삭제하지 못했습니다.");
    } finally {
      setDeletingMessageIds((prev) => {
        const next = new Set(prev);
        next.delete(messageId);
        return next;
      });
    }
  }, [projectId, channelId]);

  function retryRealtime() {
    setRealtimeError(null);
    setRetryToken((token) => token + 1);
  }

  const retryLoad = useCallback(() => setLoadToken((token) => token + 1), []);

  return {
    messages,
    isLoading,
    error,
    realtimeError,
    sendMessage,
    isSending,
    retryRealtime,
    retryLoad,
    hasOlder,
    isLoadingOlder,
    loadOlder,
    deleteMessage,
    deletingMessageIds,
  };
}
