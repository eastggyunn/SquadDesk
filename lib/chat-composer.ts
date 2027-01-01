import { createProjectCache } from "@/lib/supabase/hooks/project-cache";
import type { FileToSend } from "@/lib/supabase/hooks/use-chat-attachment-uploads";
import type { PickedMention } from "@/components/chat/mention-popover";
import { discardRecovery, fileInfo, getRecovery, putRecovery, recoveryFiles, subscribeRecovery, type ChatEntry, type FileInfo } from "@/lib/recovery/store";

interface Draft {
  text: string;
  mentions: PickedMention[];
  files: FileToSend[];
  requestId: string;
  error?: string;
  missing?: FileInfo[];
}

// 파일 객체는 디스크에 저장하지 않고 계정 전환 시 다른 프로젝트 캐시와 함께 지운다.
const drafts = createProjectCache<Draft>();
const versions = createProjectCache<ChatEntry>();
const empty: Draft = { text: "", mentions: [], files: [], requestId: "" };
const listeners = new Set<() => void>();

export function subscribeDraft(listener: () => void) {
  listeners.add(listener);
  const unsubscribe = subscribeRecovery(listener);
  return () => { listeners.delete(listener); unsubscribe(); };
}

export function getDraft(key: string) {
  const item = getRecovery(key);
  if (item?.kind === "chat" && item !== versions.get(key)) {
    const local = recoveryFiles(key);
    const files: FileToSend[] = [];
    const missing: FileInfo[] = [];
    for (const info of item.files) {
      const file = local.get(info.id);
      if (file) files.push({ file, attachment: { id: info.id, kind: info.kind, name: info.name } });
      else missing.push(info);
    }
    drafts.set(key, { text: item.text, mentions: item.mentions, requestId: item.requestId, files, missing });
    versions.set(key, item);
  } else if (!item && versions.has(key)) {
    versions.delete(key);
    drafts.delete(key);
  }
  return drafts.get(key) ?? empty;
}

export function editDraft(key: string, patch: Partial<Omit<Draft, "requestId">>) {
  const old = getDraft(key);
  const next = { ...old, ...patch };
  if (!next.text && !next.files.length && !next.missing?.length && !next.error) {
    drafts.delete(key);
    versions.delete(key);
    discardRecovery(key);
  }
  else {
    if (old.text !== next.text || old.files !== next.files || old.mentions !== next.mentions)
      next.requestId = crypto.randomUUID();
    drafts.set(key, next);
    if (key.startsWith("[") && (next.text || next.files.length || next.missing?.length)) {
      const [user, project, target, thread] = JSON.parse(key);
      const item: ChatEntry = {
        key, kind: "chat", user: user ?? "demo", project: project ?? "demo", target, thread,
        modified: Date.now(), stage: next.error ? "body" : "draft",
        requestId: next.requestId, text: next.text, mentions: next.mentions,
        files: [...next.files.map(({ attachment, file }) => fileInfo(attachment, file)), ...next.missing ?? []],
      };
      versions.set(key, item);
      putRecovery(item, new Map(next.files.map(({ attachment, file }) => [attachment.id, file])));
    }
  }
  listeners.forEach(listener => listener());
}

export function finishSend(key: string, sent: Draft) {
  const current = drafts.get(key);
  if (!current) return;
  const files = current.files.filter(item => !sent.files.includes(item));
  const clearText = sent.mentions === current.mentions && current.text === sent.text;
  if (!clearText && files.length === current.files.length) return;
  editDraft(key, { files, ...(clearText ? { text: "", mentions: [] } : {}) });
}
