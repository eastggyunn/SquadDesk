import { memo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { Ellipsis, Eye, Loader2, Bug, MessageSquare, ListPlus, RefreshCw, Trash2 } from "lucide-react";
import type { Attachment, ChatMessage } from "@/lib/types";
import { getAvatarColor } from "@/lib/avatar-color";
import { AttachmentIcon, isImageAttachment } from "@/components/kanban/attachment-icon";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { createAttachmentPreviewUrl, downloadAttachment } from "@/lib/supabase/repositories/attachments";
import { AttachmentPreviewModal } from "@/components/ui/attachment-preview-modal";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { UploadingLabel } from "@/components/ui/uploading-label";
import { FADE, SPRING } from "@/lib/motion";
import { ChatBubble } from "./chat-bubble";
import type {
  AttachmentDeleteState,
  PendingChatAttachment,
} from "@/lib/supabase/hooks/use-chat-attachment-uploads";

interface MessageRowProps {
  message: ChatMessage;
  onThread: (id: string) => void;
  onConvert: (message: ChatMessage, target: "kanban" | "bugs") => void;
  /** 바로 앞 메시지가 같은 사람이면 이름·아바타를 생략하고 말풍선을 붙인다. */
  isGrouped: boolean;
  /** 바로 뒤 메시지도 같은 사람이면 말풍선 아래 모서리를 붙이고 시각은 묶음 마지막에만 쓴다. */
  joinsNext: boolean;
  /** 내가 보낸 메시지 — 오른쪽에 반전색 말풍선으로 놓인다. */
  isOwn: boolean;
  /** 화면을 연 뒤 새로 온 메시지(말풍선 등장 애니메이션). */
  isFresh: boolean;
  /** Supabase 모드에서 이 메시지에 딸린, 아직 업로드 중이거나 실패한 첨부. */
  pendingAttachments?: PendingChatAttachment[];
  onRetryAttachment?: (messageId: string, attachmentId: string) => void;
  /** attachmentId -> 삭제 진행/실패 상태. */
  attachmentDeleteState?: Map<string, AttachmentDeleteState>;
  onDeleteAttachment?: (messageId: string, attachment: Attachment) => void;
  /** 본인 메시지일 때만 툴바에 삭제 버튼을 보여준다(실제 권한 경계는 DB의 RLS). */
  onDeleteMessage?: (messageId: string) => void;
  /** 삭제 요청이 진행 중이면 행을 흐리게 하고 다시 누를 수 없게 한다. */
  isDeleting?: boolean;
}

type ChipTone = "default" | "muted" | "error";

/** 말풍선 안에 놓이는 첨부 칩 — 말풍선 색 위에 반투명으로 얹혀 두 말풍선 모두에서 읽힌다. */
const CHIP_TONE_CLASSNAME: Record<ChipTone, string> = {
  default: "bg-zinc-950/10 text-current",
  muted: "bg-zinc-950/10 text-current opacity-70",
  error: "bg-red-500/15 text-red-400",
};

function AttachmentChip({ tone = "default", children }: { tone?: ChipTone; children: ReactNode }) {
  return (
    <span className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs ${CHIP_TONE_CLASSNAME[tone]}`}>
      {children}
    </span>
  );
}

function MessageRowComponent({
  message,
  onThread,
  onConvert,
  isGrouped,
  joinsNext,
  isOwn,
  isFresh,
  pendingAttachments,
  onRetryAttachment,
  attachmentDeleteState,
  onDeleteAttachment,
  onDeleteMessage,
  isDeleting = false,
}: MessageRowProps) {
  const initials = message.author.name.slice(0, 1);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [previewingAttachment, setPreviewingAttachment] = useState<Attachment | null>(null);
  const [attachmentPendingDelete, setAttachmentPendingDelete] = useState<Attachment | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [showActions, setShowActions] = useState(false);
  const [isConfirmingMessageDelete, setIsConfirmingMessageDelete] = useState(false);

  // 첨부·메시지 삭제는 내 메시지에만 보인다(실제 권한 경계는 DB의 RLS). 콜백은 Supabase 모드에서만 온다.
  const canDeleteAttachments = isOwn && Boolean(onDeleteAttachment);
  const canDeleteMessage = isOwn && Boolean(onDeleteMessage) && !isDeleting;

  function confirmDeleteMessage() {
    onDeleteMessage?.(message.id);
    setIsConfirmingMessageDelete(false);
  }

  function confirmDeleteAttachment() {
    if (attachmentPendingDelete) onDeleteAttachment?.(message.id, attachmentPendingDelete);
    setAttachmentPendingDelete(null);
  }

  async function handleDownload(attachment: Attachment) {
    if (!attachment.storagePath) return;
    try {
      await downloadAttachment(getBrowserSupabaseClient(), {
        storagePath: attachment.storagePath,
        name: attachment.name,
      });
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "다운로드에 실패했습니다.");
    }
  }

  async function resolvePreviewUrl(attachment: Attachment): Promise<string> {
    if (!attachment.storagePath) throw new Error("파일을 찾을 수 없습니다.");
    return createAttachmentPreviewUrl(getBrowserSupabaseClient(), attachment.storagePath);
  }

  const attachmentList =
    ((message.attachments && message.attachments.length > 0) ||
      (pendingAttachments && pendingAttachments.length > 0)) && (
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {message.attachments?.map((attachment) => {
          const deleteState = attachmentDeleteState?.get(attachment.id);

          if (deleteState?.status === "deleting") {
            return (
              <AttachmentChip key={attachment.id} tone="muted">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span className="max-w-[140px] truncate">{attachment.name}</span>
                <span className="shrink-0 text-zinc-500">삭제 중...</span>
              </AttachmentChip>
            );
          }

          if (deleteState?.status === "error") {
            return (
              <AttachmentChip key={attachment.id} tone="error">
                <span className="max-w-[140px] truncate" title={deleteState.message}>
                  {attachment.name}
                </span>
                <span className="shrink-0" title={deleteState.message}>
                  삭제 실패
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteAttachment?.(message.id, attachment)}
                  title="다시 삭제"
                  className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 font-medium text-red-300 transition-colors hover:bg-red-500/15"
                >
                  <RefreshCw className="h-3 w-3" />
                  재시도
                </button>
              </AttachmentChip>
            );
          }

          return (
            <AttachmentChip key={attachment.id}>
              <AttachmentIcon kind={attachment.kind} className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
              {attachment.storagePath ? (
                <button
                  type="button"
                  onClick={() => handleDownload(attachment)}
                  title="다운로드"
                  className="max-w-[180px] truncate text-left hover:underline"
                >
                  {attachment.name}
                </button>
              ) : (
                <span className="max-w-[180px] truncate">{attachment.name}</span>
              )}
              {attachment.storagePath && isImageAttachment(attachment) && (
                <button
                  type="button"
                  onClick={() => setPreviewingAttachment(attachment)}
                  title="미리보기"
                  className="shrink-0 rounded p-0.5 text-zinc-500 transition-colors hover:text-cyan-400"
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
              )}
              {canDeleteAttachments && (
                <button
                  type="button"
                  onClick={() => setAttachmentPendingDelete(attachment)}
                  title="삭제"
                  className="shrink-0 rounded p-0.5 text-zinc-500 transition-colors hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </AttachmentChip>
          );
        })}
        {pendingAttachments?.map(({ attachment, status }) =>
          status === "uploading" ? (
            <AttachmentChip key={attachment.id} tone="muted">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="max-w-[140px] truncate">{attachment.name}</span>
              <span className="shrink-0 text-zinc-500">
                <UploadingLabel attachmentId={attachment.id} />
              </span>
            </AttachmentChip>
          ) : (
            <AttachmentChip key={attachment.id} tone="error">
              <span className="max-w-[140px] truncate">{attachment.name}</span>
              <span className="shrink-0">업로드 실패</span>
              <button
                type="button"
                onClick={() => onRetryAttachment?.(message.id, attachment.id)}
                title="다시 업로드"
                className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 font-medium text-red-300 transition-colors hover:bg-red-500/15"
              >
                <RefreshCw className="h-3 w-3" />
                재시도
              </button>
            </AttachmentChip>
          )
        )}
      </div>
    );

  const toolbar = (
    <div className="flex items-center gap-0.5 rounded-full bg-zinc-900 p-0.5 shadow-md touch:[&>button]:p-3.5 max-md:[&>button]:p-3.5 [&>button:focus-visible]:ring-2 [&>button:focus-visible]:ring-cyan-400">
      <button type="button" title="스레드 답글" aria-label="스레드 답글"
        onClick={() => onThread(message.threadId ?? message.id)}
        className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-cyan-400">
        <MessageSquare className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="작업으로 만들기" aria-label="작업으로 만들기" onClick={() => onConvert(message, "kanban")}
        className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
      >
        <ListPlus className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="버그로 등록" aria-label="버그로 등록" onClick={() => onConvert(message, "bugs")}
        className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
      >
        <Bug className="h-4 w-4" />
      </button>
      {canDeleteMessage && (
        <button
          type="button"
          title="메시지 삭제"
          aria-label="메시지 삭제"
          onClick={() => setIsConfirmingMessageDelete(true)}
          className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-red-400"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  return (
    // 삭제되면 높이를 접으며 흐려져 아래 메시지가 끊김 없이 올라온다(chat-room의 AnimatePresence).
    // overflow-hidden은 exit 동안에만 건다 — 평소엔 말풍선 옆 호버 툴바가 잘리면 안 된다.
    <motion.div
      aria-busy={isDeleting || undefined}
      animate={{ opacity: isDeleting ? 0.5 : 1 }}
      exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden", transition: SPRING.exit }}
      transition={FADE}
      className={`flex gap-2 px-4 ${isOwn ? "flex-row-reverse" : ""} ${isGrouped ? "pt-0.5" : "pt-3"} ${
        isDeleting ? "pointer-events-none" : ""
      }`}
    >
      {!isOwn && (
        <div className="w-8 shrink-0">
          {!isGrouped && (
            <span
              className={`mt-5 flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium ${getAvatarColor(
                message.author.name
              )}`}
            >
              {initials}
            </span>
          )}
        </div>
      )}

      <div data-bubble-column className={`flex w-[75%] min-w-0 flex-col ${isOwn ? "items-end" : "items-start"}`}>
        {!isGrouped && !isOwn && (
          <div className="mb-1 flex items-baseline gap-1.5 px-1">
            <span className="text-xs font-medium text-zinc-300">{message.author.name}</span>
            <span className="text-[11px] text-zinc-500">{message.author.role}</span>
          </div>
        )}
        {message.threadId && <button type="button" className="mb-1 px-1 text-xs text-cyan-400" onClick={() => onThread(message.threadId!)}>
          ↳ 스레드 보기
        </button>}
        <div className="group relative max-w-full">
          <ChatBubble
            text={message.content}
            footer={attachmentList}
            isOwn={isOwn}
            isFresh={isFresh}
            joinsPrev={isGrouped}
            joinsNext={joinsNext}
          />

          <div
            className={`message-actions pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 max-md:bottom-full max-md:top-auto max-md:translate-y-0 max-md:pb-1 ${
              isOwn ? "right-full pr-2 max-md:right-0 max-md:pr-0" : "left-full pl-2 max-md:left-0 max-md:pl-0"
            }`}
          >
            {toolbar}
          </div>
        </div>
        {!joinsNext && <span className="mt-1 px-1 text-[11px] text-zinc-500">{message.timestamp}</span>}
        {downloadError && <p className="mt-1 px-1 text-xs text-red-400">{downloadError}</p>}
      </div>

      <button type="button" ref={more} aria-expanded={showActions} aria-label="메시지 더보기"
        onClick={() => setShowActions(value => !value)}
        className="message-more h-10 w-9 shrink-0 items-center justify-center self-center rounded-full text-zinc-400 hover:bg-zinc-800">
        <Ellipsis className="h-4 w-4" />
      </button>
      <AnchoredPopover open={showActions} anchorRef={more} onClose={() => setShowActions(false)}
        align={isOwn ? "start" : "end"} widthClassName="w-fit" padded={false}>
        <div onClick={() => setShowActions(false)}>{toolbar}</div>
      </AnchoredPopover>

      <AttachmentPreviewModal
        open={previewingAttachment !== null}
        fileName={previewingAttachment?.name ?? ""}
        resolveUrl={previewingAttachment ? () => resolvePreviewUrl(previewingAttachment) : null}
        onClose={() => setPreviewingAttachment(null)}
      />

      <DeleteConfirmModal
        open={attachmentPendingDelete !== null}
        itemLabel={attachmentPendingDelete ? `첨부파일 "${attachmentPendingDelete.name}"` : "이 첨부파일"}
        onCancel={() => setAttachmentPendingDelete(null)}
        onConfirm={confirmDeleteAttachment}
      />

      <DeleteConfirmModal
        open={isConfirmingMessageDelete}
        itemLabel={message.attachments?.length ? "이 메시지와 첨부파일" : "이 메시지"}
        onCancel={() => setIsConfirmingMessageDelete(false)}
        onConfirm={confirmDeleteMessage}
      />
    </motion.div>
  );
}

export const MessageRow = memo(MessageRowComponent);
