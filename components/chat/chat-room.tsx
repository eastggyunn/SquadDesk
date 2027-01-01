"use client";

import { isImeComposing } from "@/lib/ime";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { findMessages } from "@/lib/supabase/repositories/chat";
import { useRouter } from "next/navigation";
import { chatWorkDrafts } from "@/lib/chat-work-draft";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, AtSign, ChevronDown, Hash, PanelRight, Paperclip, Send, X } from "lucide-react";
import { SlideOverPanel } from "@/components/ui/slide-over-panel";
import type { Attachment, ChatMessage } from "@/lib/types";
import { formatChatTimestamp } from "@/lib/format";
import { AttachmentIcon, inferAttachmentKind } from "@/components/kanban/attachment-icon";
import { useChatStore } from "@/lib/store/chat-store";
import { editDraft, finishSend, getDraft, subscribeDraft } from "@/lib/chat-composer";
import { useSyncExternalStore } from "react";
import { validateAttachmentFile } from "@/lib/supabase/repositories/attachments";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { useSupabaseChatMessages } from "@/lib/supabase/hooks/use-supabase-chat-messages";
import { useChatAttachmentUploads } from "@/lib/supabase/hooks/use-chat-attachment-uploads";
import type { ProjectMemberOption } from "@/lib/supabase/repositories/project-members";
import { useChatPresence } from "@/lib/supabase/hooks/use-chat-presence";
import { FADE } from "@/lib/motion";
import { useMobileNavStore } from "@/lib/store/mobile-nav-store";
import { MessageRow } from "./message-row";
import { ChannelInfoPanel } from "./channel-info-panel";
import { EmojiPopover } from "./emoji-popover";
import { extractMentionedIds, moveMentions, MOCK_MENTION_MEMBERS, MOCK_TEAM_MEMBERS, type MentionMember } from "./mention-popover";
import { MentionTextarea, type MentionTextareaHandle } from "./mention-textarea";

interface ChatRoomProps {
  channelName: string;
  isInfoOpen: boolean;
  setIsInfoOpen: (open: boolean) => void;
  sourceChannelId: string;
  sourceMessageId?: string;
  initialThread?: string;
  initialMessages: ChatMessage[];
  /** true면 Supabase 실데이터 + Realtime 모드, false면 기존 목업 동작을 그대로 유지한다. */
  supabaseMode: boolean;
  channelId: string | null;
  projectId: string | null;
  /** Supabase 모드에서 ChatWorkspace가 내려주는 활성 프로젝트의 실제 멤버 목록. */
  projectMembers: ProjectMemberOption[];
  projectMembersLoading: boolean;
  membersError?: string;
}

/** 데모 모드의 접속 표시 — 실시간 접속 정보가 없어 앞의 세 명을 접속 중으로 둔다. */
const MOCK_ONLINE_IDS = new Set(MOCK_TEAM_MEMBERS.slice(0, 3));
/** 마지막 입력 후 이 시간(ms)이 지나면 「입력 중」을 내린다. */
const TYPING_IDLE_MS = 4000;

function toAttachment(file: File): Attachment {
  return { id: crypto.randomUUID(), name: file.name, kind: inferAttachmentKind(file.name) };
}

export function ChatRoom({
  channelName,
  isInfoOpen,
  setIsInfoOpen,
  sourceChannelId,
  sourceMessageId,
  initialThread,
  initialMessages,
  supabaseMode,
  channelId,
  projectId,
  projectMembers,
  projectMembersLoading,
  membersError,
}: ChatRoomProps) {
  const currentUser = useCurrentUser();
  const router = useRouter();
  const convert = useCallback((message: ChatMessage, target: "kanban" | "bugs") => {
    const key = crypto.randomUUID();
    const params = new URLSearchParams({ channel: sourceChannelId, message: message.id });
    if (projectId) params.set("project", projectId);
    const source = window.location.origin + "/chat?" + params;
    chatWorkDrafts.clear();
    chatWorkDrafts.set(key, {
      projectId,
      title: message.content.trim().split("\n")[0].slice(0, 80) || message.attachments?.[0]?.name || "채팅 첨부",
      body: [message.content, "#" + channelName + " · " + message.author.name + " · " + message.timestamp, source].join("\n"),
    });
    router.push("/" + target + "?fromChat=" + key);
  }, [channelName, sourceChannelId, projectId, router]);
  const openMobileNav = useMobileNavStore((state) => state.setDrawerOpen);
  // ProjectMemberOption({id,name,role})은 MentionMember({id,name})의 상위 집합이라 그대로 대입된다.
  const mentionMembers: MentionMember[] = supabaseMode ? projectMembers : MOCK_MENTION_MEMBERS;
  const supabaseChat = useSupabaseChatMessages(channelId, projectId, currentUser.id, currentUser.assignee);
  const uploads = useChatAttachmentUploads(channelId, projectId, currentUser.id, supabaseChat.messages);

  const mockMessages = useChatStore(state => state.messages[sourceChannelId]) ?? initialMessages;
  const messages = supabaseMode ? supabaseChat.messages : mockMessages;

  const [search, setSearch] = useState("");
  const [thread, setThread] = useState<string | null>(initialThread ?? null);
  const [limit, setLimit] = useState(50);
  const [result, setResult] = useState<{ messages: ChatMessage[]; more: boolean; total: number }>();
  const [searchError, setSearchError] = useState(false);
  const [retry, setRetry] = useState(0);
  const query = search.trim();
  const filtering = Boolean(query || thread);
  const openThread = useCallback((id: string) => {
    if (id === thread) return;
    setSearch("");
    setLimit(50);
    setResult(undefined);
    setThread(id);
  }, [thread]);
  useEffect(() => {
    setSearchError(false);
    if (!supabaseMode || !channelId || !filtering) return;
    let active = true;
    const timer = setTimeout(() => {
      findMessages(getBrowserSupabaseClient(), channelId, query, thread, limit)
        .then(rows => { if (active) setResult(rows); })
        .catch(() => { if (active) setSearchError(true); });
    }, thread ? 0 : 250);
    return () => { active = false; clearTimeout(timer); };
  }, [supabaseMode, channelId, filtering, query, thread, messages, limit, retry]);
  const shown = !filtering ? messages : supabaseMode ? result?.messages ?? [] :
    messages.filter(m => thread ? m.id === thread || m.threadId === thread : m.content.toLowerCase().includes(query.toLowerCase()));
  const [original, setOriginal] = useState<string | null>(null);
  useEffect(() => {
    setOriginal(null);
    if (!sourceMessageId) return;
    const unavailable = "원본 메시지를 찾을 수 없습니다.";
    if (!supabaseMode) {
      const row = mockMessages.find(m => m.id === sourceMessageId);
      setOriginal(row ? row.content || "첨부 메시지" : unavailable);
      return;
    }
    if (!channelId || !projectId) return;
    let active = true;
    void getBrowserSupabaseClient().from("chat_messages").select("content")
      .eq("project_id", projectId).eq("channel_id", channelId).eq("id", sourceMessageId)
      .maybeSingle().then(({ data }) => {
        if (active) setOriginal(data ? data.content || "첨부 메시지" : unavailable);
      });
    return () => { active = false; };
  }, [sourceMessageId, mockMessages, supabaseMode, channelId, projectId]);

  const composerKey = JSON.stringify([currentUser.id, projectId, sourceChannelId, thread]);
  const composer = useSyncExternalStore(subscribeDraft, () => getDraft(composerKey), () => getDraft(composerKey));
  const draft = composer.text;
  const composerAttachments = composer.files.map(item => item.attachment);
  const infoButton = useRef<HTMLButtonElement>(null);
  const [compactInfo, setCompactInfo] = useState(false);
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1280px)");
    function update() {
      setWide(query.matches);
      if (query.matches) setCompactInfo(false);
    }
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const showingInfo = wide ? isInfoOpen : compactInfo;
  const presence = useChatPresence(
    supabaseMode ? projectId : null,
    channelId,
    currentUser.id ?? "",
    currentUser.assignee.name
  );
  const onlineIds = supabaseMode ? presence.onlineIds : MOCK_ONLINE_IDS;
  const { setTyping, typingNames } = presence;

  // 글을 쓰는 동안만 「입력 중」을 알린다 — 비우거나 잠시 멈추면 내린다.
  useEffect(() => {
    if (!draft.trim()) {
      setTyping(false);
      return;
    }
    setTyping(true);
    const timer = setTimeout(() => setTyping(false), TYPING_IDLE_MS);
    return () => clearTimeout(timer);
  }, [draft, setTyping]);
  // 목업 모드의 전송 전 첨부 목록. Supabase 모드는 같은 목적을 useAttachmentUploadState

  const [isSubmitting, setIsSubmitting] = useState(false);
  const messageListRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<MentionTextareaHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 같은 렌더 틱에서 연타된 두 번째 호출도 setState 반영 전에 즉시 걸러내기 위한 동기 가드.
  const sendGuardRef = useRef(false);

  // 처음 불러온 기록에 있던 메시지 id — 이 밖의 메시지만 "새로 온" 것으로 보고 말풍선을 움직인다.
  // ChatRoom은 채널마다 key로 새로 만들어지므로 채널을 바꾸면 다시 채워진다.
  const initialIdsRef = useRef<Set<string> | null>(null);
  if (initialIdsRef.current === null && !(supabaseMode && supabaseChat.isLoading)) {
    initialIdsRef.current = new Set(messages.map((message) => message.id));
  }

  // 맨 아래를 보고 있을 때만 아래에 붙어 따라간다 — 받은 말풍선이 열리며 커지는 동안에도 끝이 가려지지 않는다.
  // 위로 올려 예전 메시지를 읽는 중이면 새 메시지가 와도 위치를 빼앗지 않는다.
  const isPinnedRef = useRef(true);
  const hasMessages = shown.length > 0;
  const messageContentRef = useRef<HTMLDivElement>(null);
  const olderAnchor = useRef<{ element: Element; top: number } | null>(null);
  useLayoutEffect(() => {
    if (supabaseChat.isLoadingOlder || !olderAnchor.current) return;
    const { element, top } = olderAnchor.current;
    olderAnchor.current = null;
    const list = messageListRef.current;
    if (list?.contains(element)) list.scrollTop += element.getBoundingClientRect().top - top;
  }, [supabaseChat.isLoadingOlder, messages]);
  useEffect(() => {
    const list = messageListRef.current;
    const content = messageContentRef.current;
    if (!list || !content) return;
    const pin = () => {
      // scrollIntoView는 문서 등 스크롤 가능한 조상까지 모두 움직이므로, 메시지 목록만 스크롤한다.
      if (isPinnedRef.current) list.scrollTop = list.scrollHeight;
    };
    pin();
    const observer = new ResizeObserver(pin);
    observer.observe(content);
    return () => observer.disconnect();
  }, [hasMessages]);

  function handleListScroll() {
    const list = messageListRef.current;
    if (list) isPinnedRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  }

  function isOwnMessage(message: ChatMessage) {
    return supabaseMode ? message.senderId === currentUser.id : message.author.name === currentUser.assignee.name;
  }

  async function sendMessage() {
    if (composer.missing?.length) return;
    const content = draft.trim();
    if (thread && (searchError || !shown.length)) return;
    if (!content && composerAttachments.length === 0) return;
    if (sendGuardRef.current) return;
    if (query) setSearch("");


    sendGuardRef.current = true;
    isPinnedRef.current = true;
    setIsSubmitting(true);
    try {
      if (supabaseMode) {
        const message = await supabaseChat.sendMessage(content, extractMentionedIds(draft, composer.mentions),
          thread ?? undefined, composer.requestId);
        // 전송 실패 — 오류는 훅이 이미 세팅했다. draft/첨부를 지우지 않아 재시도할 수 있게 한다.
        if (!message) {
          if (getDraft(composerKey).requestId === composer.requestId) editDraft(composerKey, { error: "보내지 못한 메시지가 저장 복구함에 있습니다." });
          return;
        }

        finishSend(composerKey, composer);
        await uploads.uploadFiles(message.id, composer.files);
        return;
      }

      useChatStore.getState().appendMessage(sourceChannelId, {
        id: composer.requestId,
        author: currentUser.assignee,
        threadId: thread ?? undefined,
        content,
        timestamp: formatChatTimestamp(new Date()),
        attachments: composerAttachments.length ? composerAttachments : undefined,
      }, initialMessages);
      finishSend(composerKey, composer);
    } finally {
      sendGuardRef.current = false;
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendMessage();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    // 한글/일본어 등 IME 조합 중 확정용 Enter는 조합만 확정하고 전송하지 않는다.
    // isComposing이 브라우저마다 일관되지 않을 수 있어 legacy keyCode 229도 함께 확인한다.
    if (isImeComposing(event)) return;
    event.preventDefault();
    sendMessage();
  }

  function addFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = [...getDraft(composerKey).files];
    let error: string | undefined;
    for (const file of Array.from(fileList)) {
      const issue = supabaseMode ? validateAttachmentFile(file) : null;
      if (issue) error = issue;
      else files.push({ attachment: toAttachment(file), file });
    }
    editDraft(composerKey, { files: files.length === composer.files.length ? composer.files : files, error });
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    addFiles(event.target.files);
    event.target.value = "";
  }

  function removeComposerAttachment(id: string) {
    editDraft(composerKey, { files: composer.files.filter(item => item.attachment.id !== id), error: undefined });
  }

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden bg-zinc-900/60">
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-zinc-800/60 px-4 py-2.5 md:px-5 md:py-3.5">
        {/* 휴대폰은 채널 목록이 메뉴 서랍 안에 있다 — 채널 이름을 누르면 바로 연다. */}
        <button
          type="button"
          onClick={() => openMobileNav(true)}
          aria-label={`#${channelName} · 다른 채널 보기`}
          className="-ml-2 flex min-h-10 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 transition-[transform,background-color] duration-150 motion-control-press active:bg-zinc-800 md:hidden"
        >
          <Hash className="h-4 w-4 shrink-0 text-zinc-500" />
          <span className="truncate text-[15px] font-medium text-zinc-50">{channelName}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500" />
        </button>
        <Hash className="h-4 w-4 text-zinc-500 max-md:hidden" />
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-50 max-md:hidden">{channelName}</h1>
        {!thread && <input type="search" aria-label="채널 메시지 검색" placeholder="채널 메시지 검색"
          className="min-w-0 w-[42%] rounded-lg border border-zinc-700 bg-zinc-950/50 px-3 py-2 text-sm md:w-52"
          value={search} maxLength={120} onChange={event => {
            const value = event.target.value;
            setSearch(value);
            if (value.trim() !== query) {
              setResult(undefined);
              setLimit(50);
              setSearchError(false);
              isPinnedRef.current = true;
            }
          }} />}
        <button
          type="button"
          ref={infoButton}
          onClick={() => wide ? setIsInfoOpen(!isInfoOpen) : setCompactInfo(!compactInfo)}
          aria-expanded={showingInfo}
          aria-label={showingInfo ? "채널 정보 닫기" : "채널 정보 열기"}
          title={showingInfo ? "채널 정보 닫기" : "채널 정보 열기"}
          className={`inline-flex shrink-0 items-center justify-center rounded-full p-2.5 transition-[transform,background-color,color] duration-150 motion-control-press ${
            showingInfo ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          }`}
        >
          <PanelRight className="h-4 w-4" />
        </button>
      </div>

      {membersError && <p role="alert" className="mx-4 text-xs text-rose-400">{membersError}</p>}
      {supabaseMode && supabaseChat.error && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          <span>{supabaseChat.error}</span>
          {supabaseChat.messages.length === 0 && (
            <button
              type="button"
              onClick={supabaseChat.retryLoad}
              className="shrink-0 rounded px-2 py-0.5 font-medium text-red-300 transition-colors hover:bg-red-500/15"
            >
              다시 시도
            </button>
          )}
        </div>
      )}

      {supabaseMode && supabaseChat.realtimeError && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {supabaseChat.realtimeError}
          </span>
          <button
            type="button"
            onClick={supabaseChat.retryRealtime}
            className="shrink-0 rounded px-2 py-0.5 font-medium text-amber-300 transition-colors hover:bg-amber-500/15"
          >
            재시도
          </button>
        </div>
      )}

      {filtering && <div className="flex items-center justify-between gap-2 bg-zinc-800/60 px-4 py-2 text-xs">
        <span role="status">{thread ? "스레드" : "검색 결과"} · {searchError ? "조회 실패"
          : supabaseMode && !result ? "조회 중…"
          : `전체 ${result?.total ?? shown.length}건 중 ${shown.length}건 표시`}</span>
        {result?.more && <button className="shrink-0 text-cyan-400" onClick={() => setLimit(v => v + 50)}>더 보기</button>}
        <button className="shrink-0 text-zinc-300" onClick={() => { setSearch(""); setThread(null); setResult(undefined); }}>채널로 돌아가기</button>
      </div>}
      {thread && result?.more && shown[0] && (
        <p className="truncate border-b border-zinc-800 px-4 py-2 text-sm text-zinc-300">
          원문 · {shown[0].content || "첨부파일"}
        </p>
      )}
      {original && (
        <aside className="mx-4 mt-2 flex gap-2 rounded-lg bg-zinc-800 p-3 text-sm">
          <div className="max-h-28 flex-1 overflow-auto whitespace-pre-wrap break-words">원본 메시지 · {original}</div>
          <button type="button" className="text-xs" onClick={() => setOriginal(null)}>닫기</button>
        </aside>
      )}
      <div ref={messageListRef} onScroll={handleListScroll} className="flex-1 overflow-y-auto overflow-x-hidden py-4">
        {supabaseMode && supabaseChat.isLoading ? (
          <div className="flex h-full items-center justify-center text-sm text-zinc-500">
            메시지를 불러오는 중입니다...
          </div>
        ) : filtering && searchError ? (
          <button className="w-full p-4 text-sm" onClick={() => setRetry(v => v + 1)}>조회 실패 · 다시 시도</button>
        ) : filtering && supabaseMode && !result ? (
          <p className="p-4 text-center text-sm">메시지를 불러오는 중입니다…</p>
        ) : shown.length > 0 ? (
          <div ref={messageContentRef}>
            {!filtering && supabaseChat.hasOlder && (
              <div className="mb-3 text-center">
                <button
                  type="button"
                  className="rounded px-3 py-1 text-xs text-cyan-400 hover:bg-zinc-800 disabled:opacity-50"
                  disabled={supabaseChat.isLoadingOlder}
                  onClick={async () => {
                    const firstRow = messageContentRef.current?.children[1];
                    if (firstRow) olderAnchor.current = { element: firstRow, top: firstRow.getBoundingClientRect().top };
                    isPinnedRef.current = false;
                    const rows = await supabaseChat.loadOlder();
                    for (const row of rows) initialIdsRef.current?.add(row.id);
                  }}
                >
                  {supabaseChat.isLoadingOlder ? "불러오는 중…" : "이전 메시지 불러오기"}
                </button>
              </div>
            )}
            {/* channelId 키: 채널을 바꿀 때 이전 채널 메시지들이 한꺼번에 exit하지 않고 통째로 교체된다. */}
            <AnimatePresence key={channelId} initial={false}>
              {shown.map((message, index) => {
                const isGrouped =
                  index > 0 && shown[index - 1].author.name === message.author.name;
                const joinsNext =
                  index < shown.length - 1 && shown[index + 1].author.name === message.author.name;
                const liveAttachments = supabaseMode ? uploads.attachmentsByMessageId.get(message.id) : undefined;
                const hasRemoved = message.attachments?.some((a) => uploads.removedAttachmentIds.has(a.id));
                // liveAttachments도 삭제된 것도 없으면 message를 그대로 재사용한다 — 매 렌더마다
                // 새 객체를 만들면 MessageRow(memo)가 이 메시지의 실제 변경 없이도 다시 렌더된다.
                const rowMessage =
                  (liveAttachments && liveAttachments.length > 0) || hasRemoved
                    ? {
                        ...message,
                        attachments: [...new Map(
                          [...(message.attachments ?? []), ...(liveAttachments ?? [])].map((attachment) => [attachment.id, attachment])
                        ).values()].filter((attachment) => !uploads.removedAttachmentIds.has(attachment.id)),
                      }
                    : message;

                return (
                  <MessageRow
                    onThread={openThread}
                    onConvert={convert}
                    key={message.id}
                    message={rowMessage}
                    isGrouped={isGrouped}
                    joinsNext={joinsNext}
                    isOwn={isOwnMessage(message)}
                    isFresh={!initialIdsRef.current?.has(message.id)}
                    pendingAttachments={supabaseMode ? uploads.pendingUploadsByMessageId.get(message.id) : undefined}
                    onRetryAttachment={supabaseMode ? uploads.retryAttachmentUpload : undefined}
                    attachmentDeleteState={supabaseMode ? uploads.attachmentDeleteState : undefined}
                    onDeleteAttachment={supabaseMode ? uploads.deleteAttachment : undefined}
                    onDeleteMessage={supabaseMode ? supabaseChat.deleteMessage : undefined}
                    isDeleting={supabaseMode && supabaseChat.deletingMessageIds.has(message.id)}
                  />
                );
              })}
            </AnimatePresence>
          </div>
        ) : filtering ? (
          <p className="p-4 text-center text-sm">{thread ? "원본 메시지가 삭제되었습니다." : "일치하는 메시지가 없습니다."}</p>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Hash className="h-8 w-8 text-zinc-700" />
            <p className="text-sm text-zinc-500">#{channelName} 채널의 시작이에요</p>
            <p className="text-xs text-zinc-600">아직 메시지가 없습니다. 첫 메시지를 남겨보세요.</p>
          </div>
        )}
      </div>

      <div className="h-5 px-6">
        <AnimatePresence>
          {typingNames.length > 0 && (
            <motion.p
              key="typing"
              role="status"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={FADE}
              className="flex items-center gap-1.5 text-[11px] text-zinc-500"
            >
              <span aria-hidden="true" className="animate-spin h-3 w-3 rounded-full border border-zinc-700 border-t-zinc-400" />
              {typingNames.length === 1 ? `${typingNames[0]} 님이 입력 중` : `${typingNames.length}명이 입력 중`}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <form onSubmit={handleSubmit} className="px-3 pb-3 md:px-4 md:pb-4">
        <div className="rounded-[22px] border border-zinc-800 bg-zinc-950/70 transition-colors focus-within:border-zinc-600">
          {Boolean(composer.missing?.length) && (
            <p role="status" className="mb-2 text-sm text-amber-400">
              원본 파일 {composer.missing?.length}개를 <a className="underline" href="/recovery">저장 복구함</a>에서 다시 선택해 주세요.
            </p>
          )}
          {composerAttachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-b border-zinc-800 px-4 pb-2 pt-3">
              {composerAttachments.map((attachment) => (
                <span
                  key={attachment.id}
                  className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-300"
                >
                  <AttachmentIcon kind={attachment.kind} className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  <span className="max-w-[160px] truncate">{attachment.name}</span>
                  <button
                    type="button"
                    aria-label={attachment.name + " 첨부 취소"}
                    onClick={() => removeComposerAttachment(attachment.id)}
                    className="rounded p-0.5 text-zinc-500 transition-colors hover:text-red-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {supabaseMode && composer.error && (
            <p className="border-b border-zinc-800 px-3 pb-2 pt-3 text-xs text-red-400">
              {composer.error}
            </p>
          )}

          <MentionTextarea
            ref={composerRef}
            value={draft}
            key={composerKey}
            onChange={(text, picked) => editDraft(composerKey, {
              text, mentions: moveMentions(draft, text, composer.mentions, picked),
            })}
            onKeyDown={handleKeyDown}
            members={mentionMembers}
            isLoading={projectMembersLoading}
            placeholder={thread ? "스레드에 답글 작성" : `#${channelName}에 메시지 보내기`}
            aria-label="메시지 입력"
          />

          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFileInputChange}
            className="hidden"
          />

          <div className="flex items-center justify-between px-2 pb-2">
            <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  title="파일 첨부" aria-label="파일 첨부"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
              <EmojiPopover onSelect={(emoji) => composerRef.current?.insert(emoji)} />
              <button
                type="button"
                title="멘션"
                onClick={() => composerRef.current?.startMention()}
                className="rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
              >
                <AtSign className="h-4 w-4" />
              </button>
            </div>

            <button
                type="submit" aria-label="메시지 보내기"
              disabled={(!draft.trim() && composerAttachments.length === 0) || isSubmitting || Boolean(composer.missing?.length) || Boolean(thread && (searchError || !shown.length))}
              aria-busy={isSubmitting}
              className="flex items-center justify-center rounded-full bg-zinc-100 p-2 text-zinc-950 transition-[transform,opacity] duration-150 hover:opacity-90 motion-control-press disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      </form>
    </div>

      <SlideOverPanel open={!wide && compactInfo} onClose={() => setCompactInfo(false)}
        ariaLabel="채널 정보" widthClassName="max-w-[420px]">
        <ChannelInfoPanel channelName={channelName} members={mentionMembers}
          onlineIds={onlineIds} messages={messages} onClose={() => setCompactInfo(false)} />
      </SlideOverPanel>
      {wide && (
        // 바깥 칸과 본문이 같은 프레임에 폭을 나눠 갖고, 안쪽 내용은 고정 폭으로 유지한다.
        <aside aria-label="채널 정보" inert={!isInfoOpen} aria-hidden={!isInfoOpen}
          className={`hidden min-w-0 shrink-0 overflow-hidden transition-[flex-basis,opacity] duration-300 ease-[var(--ease-ui)] xl:block ${
            isInfoOpen ? "basis-[272px] opacity-100" : "basis-0 opacity-0"
          }`}>
          <div className="h-full w-[272px] border-l border-zinc-800/60">
            <ChannelInfoPanel channelName={channelName} members={mentionMembers} onlineIds={onlineIds}
              messages={messages} onClose={() => {
                setIsInfoOpen(false);
                infoButton.current?.focus({ preventScroll: true });
              }} />
          </div>
        </aside>
      )}
    </div>
  );
}
