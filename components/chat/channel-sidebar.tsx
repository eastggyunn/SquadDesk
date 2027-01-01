"use client";

import { isImeComposing } from "@/lib/ime";
import { useRef, useState } from "react";
import { PanelItem, PanelSection } from "@/components/layout/context-panel";
import { Hash, Plus, Settings, Trash2 } from "lucide-react";
import type { ChatChannel } from "@/lib/store/chat-store";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { CreateNamePopover } from "@/components/ui/create-name-popover";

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
  const addButton = useRef<HTMLButtonElement>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [editingChannel, setEditingChannel] = useState<{ id: string; name: string } | null>(null);
  const [deletingChannelId, setDeletingChannelId] = useState<string | null>(null);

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
    <>
      <PanelSection title="채널" action={
        <button type="button" onClick={() => setIsAdding(previous => !previous)} ref={addButton} aria-haspopup="dialog" aria-expanded={isAdding}
          aria-label="채널 추가" title="채널 추가" disabled={isAddingChannel}
          className="motion-icon-press rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-surface-hover hover:text-zinc-100">
          <Plus className="h-4 w-4" />
        </button>
      }>
        {error && !isAdding && (
          <p role="alert" className="mx-2 mb-2 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-xs text-red-400">
            {error}
          </p>
        )}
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
            <div key={channel.id} className="group relative">
              <PanelItem active={isActive} onClick={() => onSelectChannel(channel.id)}
                icon={<Hash className="h-4 w-4" />}>
                <span className="block truncate group-hover:pr-11 group-focus-within:pr-11 touch:pr-11">{channel.name}</span>
              </PanelItem>

              <div className="pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 touch:pointer-events-auto touch:opacity-100">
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
      </PanelSection>

      <CreateNamePopover anchorRef={addButton} open={isAdding} item="채널" placeholder="예: 기획-회의"
        names={channels.map(channel => channel.name)} error={error}
        onClose={() => setIsAdding(false)} onCreate={onAddChannel} />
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
    </>
  );
}
