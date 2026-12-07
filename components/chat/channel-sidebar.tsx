"use client";

import { useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Hash, Plus, Settings, Trash2 } from "lucide-react";
import type { ChatChannel } from "@/lib/store/chat-store";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { primaryButtonSm } from "@/components/ui/button-styles";
import { SPRING } from "@/lib/motion";

interface ChannelSidebarProps {
  channels: ChatChannel[];
  activeChannelId: string;
  /** Supabase 실데이터 모드면 삭제 버튼이 "보관"으로 동작·안내된다(메시지 이력 보존). */
  isSupabaseMode: boolean;
  error?: string | null;
  /** 채널 추가 요청이 진행 중인 동안 입력창·생성 버튼을 비활성화한다(목업 모드는 항상 false). */
  isAddingChannel: boolean;
  onSelectChannel: (channelId: string) => void;
  /** 생성 성공(또는 이미 저장된 이름으로 reconcile) 여부를 반환한다 — 성공했을 때만 입력을 비우고 폼을 닫는다. */
  onAddChannel: (name: string) => Promise<boolean>;
  onRenameChannel: (channelId: string, name: string) => void;
  onArchiveChannel: (channelId: string) => void;
}


/** 한글 IME 조합을 확정하는 Enter인지 — 채팅 입력창과 같은 판정(isComposing이 브라우저마다 달라 keyCode 229도 본다). */
function isImeComposing(event: KeyboardEvent<HTMLInputElement>) {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

/** 채널 삭제 버튼은 Supabase 모드에서 보관(archive)으로 동작하므로, 되돌릴 수 있는 동작임을 알리는 문구·톤으로 확인 모달을 띄운다. */
const ARCHIVE_CONFIRM_COPY = {
  description: "이 채널을 보관하시겠습니까?",
  helperText: "보관된 채널은 목록에서 사라지지만 메시지 기록은 유지됩니다.",
  confirmLabel: "보관",
  tone: "neutral" as const,
};

/** 채널 목록 — 채팅 화면이 레일 옆 글래스 패널(<ContextPanel>)에 넣는다. */
export function ChannelSidebar({
  channels,
  activeChannelId,
  isSupabaseMode,
  error,
  isAddingChannel,
  onSelectChannel,
  onAddChannel,
  onRenameChannel,
  onArchiveChannel,
}: ChannelSidebarProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [editingChannel, setEditingChannel] = useState<{ id: string; name: string } | null>(null);
  const [deletingChannelId, setDeletingChannelId] = useState<string | null>(null);

  async function handleCreateChannel() {
    if (isAddingChannel) return; // 저장 중 재실행 방지 — 실제 중복 방지는 훅의 in-flight guard가 보장한다
    const trimmed = newChannelName.trim();
    if (!trimmed) return;
    const succeeded = await onAddChannel(trimmed);
    // 성공했을 때만 입력을 비우고 폼을 닫는다 — 중복/네트워크 실패면 입력값과 오류 문구(error prop)를
    // 그대로 유지해 사용자가 고쳐서 다시 시도할 수 있게 한다.
    if (succeeded) {
      setNewChannelName("");
      setIsAdding(false);
    }
  }

  function startEditing(channel: ChatChannel) {
    setEditingChannel({ id: channel.id, name: channel.name });
  }

  function commitEditing() {
    const trimmed = editingChannel?.name.trim();
    if (editingChannel && trimmed) {
      onRenameChannel(editingChannel.id, trimmed);
    }
    setEditingChannel(null);
  }

  return (
    <div className="flex flex-col">
      <div>
        {error && (
          <p className="mx-2 mb-2 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[11px] text-red-400">
            {error}
          </p>
        )}

        <div className="flex min-h-7 items-center justify-between pb-1 pl-3">
          <h2 className="text-xs text-zinc-500">채널</h2>
          <button
            type="button"
            onClick={() => setIsAdding((prev) => !prev)}
            title="채널 추가"
            className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-surface-hover hover:text-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <AnimatePresence initial={false}>
          {isAdding && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={SPRING.collapse}
              className="overflow-hidden px-2"
            >
              <div className="mb-2 flex items-center gap-1.5">
                <input
                  autoFocus
                  value={newChannelName}
                  disabled={isAddingChannel}
                  aria-busy={isAddingChannel}
                  onChange={(event) => setNewChannelName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !isImeComposing(event)) {
                      event.preventDefault();
                      handleCreateChannel();
                    }
                  }}
                  placeholder="새 채널 이름"
                  className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 transition-opacity duration-150 focus:border-cyan-500 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={handleCreateChannel}
                  disabled={isAddingChannel}
                  aria-busy={isAddingChannel}
                  className={`shrink-0 ${primaryButtonSm}`}
                >
                  {isAddingChannel ? "생성 중..." : "생성"}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <nav className="space-y-0.5">
          {channels.map((channel) => {
            const isActive = channel.id === activeChannelId;
            const isEditing = editingChannel?.id === channel.id;

            if (isEditing) {
              return (
                <div key={channel.id} className="flex items-center gap-1 px-2 py-1">
                  <Hash className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <input
                    autoFocus
                    value={editingChannel.name}
                    onChange={(event) =>
                      setEditingChannel({ id: editingChannel.id, name: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !isImeComposing(event)) {
                        event.preventDefault();
                        commitEditing();
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingChannel(null);
                      }
                    }}
                    onBlur={commitEditing}
                    className="w-full min-w-0 rounded-md border border-cyan-500/50 bg-zinc-950 px-2 py-1 text-sm text-zinc-100 focus:outline-none"
                  />
                </div>
              );
            }

            return (
              <div
                key={channel.id}
                className={`group flex items-center rounded-xl pr-1 transition-[background-color,box-shadow] ${
                  isActive ? "bg-surface-raised shadow-raised" : "hover:bg-surface-hover"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChannel(channel.id)}
                  data-panel-item
                  className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-sm transition-colors ${
                    isActive ? "font-medium text-zinc-50" : "text-zinc-300 group-hover:text-zinc-100"
                  }`}
                >
                  <Hash className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{channel.name}</span>
                </button>

                <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex touch:flex">
                  <button
                    type="button"
                    onClick={() => startEditing(channel)}
                    title="채널 이름 수정"
                    className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-700 hover:text-zinc-200"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingChannelId(channel.id)}
                    title={isSupabaseMode ? "채널 보관" : "채널 삭제"}
                    className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-700 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </nav>
      </div>

      <DeleteConfirmModal
        open={deletingChannelId !== null}
        itemLabel="이 채널"
        {...(isSupabaseMode ? ARCHIVE_CONFIRM_COPY : {})}
        onCancel={() => setDeletingChannelId(null)}
        onConfirm={() => {
          if (deletingChannelId) onArchiveChannel(deletingChannelId);
          setDeletingChannelId(null);
        }}
      />
    </div>
  );
}
