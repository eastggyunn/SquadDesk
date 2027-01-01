"use client";

import { useMemo, type ReactNode } from "react";
import { ExternalLink, Link2, X } from "lucide-react";
import type { Attachment, ChatMessage } from "@/lib/types";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { downloadAttachment } from "@/lib/supabase/repositories/attachments";
import { AttachmentIcon } from "@/components/kanban/attachment-icon";
import { UserAvatar } from "@/components/profile/user-avatar";

export interface ChannelMember {
  id: string;
  name: string;
  role?: string;
}

interface ChannelInfoPanelProps {
  channelName: string;
  members: ChannelMember[];
  onlineIds: Set<string>;
  messages: ChatMessage[];
  onClose: () => void;
}

const URL_PATTERN = /https?:\/\/[^\s<>"')\]]+/g;
const MAX_ITEMS = 8;

interface SharedFile {
  attachment: Attachment;
  author: string;
  timestamp: string;
}

interface SharedLink {
  url: string;
  author: string;
}

/** 최근 것부터 공유된 파일·링크를 모은다(같은 링크는 한 번만). */
function collectShared(messages: ChatMessage[]) {
  const files: SharedFile[] = [];
  const links: SharedLink[] = [];
  const seenLinks = new Set<string>();

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    message.attachments?.forEach((attachment) => {
      if (files.length < MAX_ITEMS) files.push({ attachment, author: message.author.name, timestamp: message.timestamp });
    });
    for (const url of message.content.match(URL_PATTERN) ?? []) {
      if (links.length >= MAX_ITEMS || seenLinks.has(url)) continue;
      seenLinks.add(url);
      links.push({ url, author: message.author.name });
    }
    if (files.length >= MAX_ITEMS && links.length >= MAX_ITEMS) break;
  }
  return { files, links };
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="px-1 text-[11px] font-medium text-zinc-500">
        {title}
        {count !== undefined && <span className="ml-1 text-zinc-600">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-1 text-xs text-zinc-600">{children}</p>;
}

/** 채팅 오른쪽 「채널 정보」 — 멤버와 접속 상태, 최근 공유된 파일·링크. */
export function ChannelInfoPanel({ channelName, members, onlineIds, messages, onClose }: ChannelInfoPanelProps) {
  const { files, links } = useMemo(() => collectShared(messages), [messages]);
  // 접속 중인 사람을 위로.
  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => Number(onlineIds.has(b.id)) - Number(onlineIds.has(a.id))),
    [members, onlineIds]
  );
  const onlineCount = members.filter((member) => onlineIds.has(member.id)).length;

  function openFile(attachment: Attachment) {
    if (attachment.storagePath) {
      downloadAttachment(getBrowserSupabaseClient(), { storagePath: attachment.storagePath, name: attachment.name }).catch(
        () => undefined
      );
    } else if (attachment.url) {
      window.open(attachment.url, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center justify-between border-b border-zinc-800/60 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-zinc-100">채널 정보</h2>
          <p className="truncate text-[11px] text-zinc-500">#{channelName}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="채널 정보 닫기"
          className="rounded-full p-1.5 text-zinc-500 transition-[transform,background-color,color] duration-150 hover:bg-zinc-800 hover:text-zinc-200 motion-control-press"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
        <Section title={`멤버 · 접속 ${onlineCount}`} count={members.length}>
          {sortedMembers.length === 0 ? (
            <Empty>멤버를 불러오는 중입니다.</Empty>
          ) : (
            <ul className="flex flex-col">
              {sortedMembers.map((member) => {
                const online = onlineIds.has(member.id);
                return (
                  <li key={member.id} className="flex items-center gap-2.5 rounded-lg px-1 py-1.5">
                    <span className="relative shrink-0">
                      <UserAvatar name={member.name} className="h-7 w-7 text-[11px]" />
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-zinc-900 transition-colors ${
                          online ? "bg-emerald-400" : "bg-zinc-600"
                        }`}
                      />
                    </span>
                    <span className={`min-w-0 flex-1 truncate text-sm ${online ? "text-zinc-100" : "text-zinc-500"}`}>
                      {member.name}
                    </span>
                    {member.role && <span className="shrink-0 text-[11px] text-zinc-600">{member.role}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section title="최근 공유된 파일" count={files.length || undefined}>
          {files.length === 0 ? (
            <Empty>아직 공유된 파일이 없습니다.</Empty>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {files.map(({ attachment, author, timestamp }) => (
                <li key={attachment.id}>
                  <button
                    type="button"
                    onClick={() => openFile(attachment)}
                    title={`${attachment.name} 받기`}
                    className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-zinc-800/60"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-800">
                      <AttachmentIcon kind={attachment.kind} className="h-3.5 w-3.5 text-cyan-400" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs text-zinc-200">{attachment.name}</span>
                      <span className="block truncate text-[11px] text-zinc-500">
                        {author} · {timestamp}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="공유된 링크" count={links.length || undefined}>
          {links.length === 0 ? (
            <Empty>대화에 나온 링크가 여기에 모입니다.</Empty>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {links.map(({ url, author }) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-center gap-2.5 rounded-lg px-1 py-1.5 transition-colors hover:bg-zinc-800/60"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-800">
                      <Link2 className="h-3.5 w-3.5 text-zinc-400" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs text-zinc-200">{url.replace(/^https?:\/\//, "")}</span>
                      <span className="block truncate text-[11px] text-zinc-500">{author}</span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-zinc-600 opacity-0 transition-opacity group-hover:opacity-100" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
