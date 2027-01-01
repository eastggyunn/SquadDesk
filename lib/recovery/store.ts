import type { PickedMention } from "@/components/chat/mention-popover";
import type { Attachment } from "@/lib/types";
import type { TaskWriteInput } from "@/lib/supabase/repositories/tasks";
import type { BugWriteInput } from "@/lib/supabase/repositories/bugs";

type Content = { title: string; body: string };
export type DocumentDraft = { content: Content; base: { content: Content; updatedAt: string } };
export type FileInfo = { id: string; name: string; size: number; lastModified: number; kind: Attachment["kind"] };
export type Publication = { id: string; categoryId: string; requestId: string };
type Work = {
  target?: string;
  createId?: string;
  version?: string;
  savedBody?: string;
  known: string[];
  publications: Publication[];
} & ({ kind: "task"; input: TaskWriteInput } | { kind: "bug"; input: BugWriteInput });
type Payload = Work | { kind: "document"; target: string; draft: DocumentDraft }
  | { kind: "chat"; target: string; thread: string | null; text: string; mentions: PickedMention[]; requestId: string }
  | { kind: "upload"; target: string; message: string };
export type Entry = Payload & {
  key: string; user: string; project: string; modified: number;
  stage: "draft" | "body" | "attachment" | "publish" | "conflict";
  files: FileInfo[];
};
export type WorkEntry = Extract<Entry, { kind: "task" | "bug" }>;
export type ChatEntry = Extract<Entry, { kind: "chat" }>;

const prefix = "squaddesk:recovery:v1:";
const oldPrefix = "squaddesk:draft:";
let owner: string | null = null;
let allowed = new Set<string>();
const entries = new Map<string, Entry>();
const binaries = new Map<string, Map<string, File>>();
const listeners = new Set<() => void>();
const empty: Entry[] = [];
let snapshot = empty;
let volatile = false;
export const getRecovery = (key: string) => entries.get(key);
export const recoveryFiles = (key: string) => new Map(binaries.get(key));
export const recoverySnapshot = () => snapshot;
export const emptySnapshot = () => empty;
export const memoryOnly = () => volatile;
export function subscribeRecovery(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function notify() {
  snapshot = [...entries.values()].sort((a,b) => b.modified - a.modified);
  listeners.forEach(listener => listener());
}

export function fileInfo(a: Attachment, file: File): FileInfo {
  return { id: a.id, kind: a.kind, name: file.name, size: file.size, lastModified: file.lastModified };
}

function erase(key: string) {
  entries.delete(key);
  binaries.delete(key);
  try { sessionStorage.removeItem(prefix + key); } catch { volatile = true; }
}

function storedKeys(namespace = prefix) {
  const list: string[] = [];
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(namespace)) list.push(key.slice(namespace.length));
    }
  } catch { volatile = true; }
  return list;
}

// 서버에서 확인한 사용자와 소속 프로젝트를 받은 뒤에만 탭 기록을 공개한다.
export function unlockRecovery(user: string, projects: string[]) {
  owner = user;
  allowed = new Set(projects);
  for (const key of new Set([...entries.keys(), ...storedKeys()])) {
    try {
      const item: Entry = entries.get(key) ?? JSON.parse(sessionStorage.getItem(prefix + key) ?? "null");
      if (!item || item.key !== key || item.user !== user || !allowed.has(item.project) ||
          !Array.isArray(item.files) || !["task","bug","document","chat","upload"].includes(item.kind)) {
        erase(key);
      } else entries.set(key, item);
    } catch { erase(key); }
  }
  // 기존 문서 편집기에서 남긴 같은 사용자의 초안도 한 번만 옮긴다.
  for (const key of storedKeys(oldPrefix)) {
    const [id, project, target] = key.split(":");
    try {
      if (id === user && allowed.has(project) && target && !entries.has(key)) {
        const draft: DocumentDraft = JSON.parse(sessionStorage.getItem(oldPrefix + key) ?? "null");
        if (typeof draft?.content?.title === "string" && typeof draft.content.body === "string" &&
            typeof draft.base?.updatedAt === "string" && typeof draft.base.content?.title === "string" &&
            typeof draft.base.content.body === "string") {
          putRecovery({ kind: "document", key, user, project, target, modified: Date.now(), stage: "draft", files: [], draft });
        }
      }
    } catch { /* 손상된 이전 형식은 열지 않는다. */ }
    try { sessionStorage.removeItem(oldPrefix + key); } catch { volatile = true; }
  }
  notify();
}

export function lockRecovery(discard = false) {
  owner = null;
  allowed.clear();
  if (discard) for (const key of storedKeys()) erase(key);
  if (discard) for (const key of storedKeys(oldPrefix)) {
    try { sessionStorage.removeItem(oldPrefix + key); } catch { volatile = true; }
  }
  entries.clear();
  binaries.clear();
  notify();
}

export function putRecovery(item: Entry, files?: Map<string, File>) {
  if (!owner || item.user !== owner || !allowed.has(item.project)) return;
  entries.set(item.key, item);
  const keep = new Map<string, File>();
  for (const meta of item.files) {
    const file = (files ?? binaries.get(item.key))?.get(meta.id);
    if (file) keep.set(meta.id, file);
  }
  if (keep.size) binaries.set(item.key, keep);
  else binaries.delete(item.key);
  try { sessionStorage.setItem(prefix + item.key, JSON.stringify(item)); }
  catch {
    volatile = true;
    // 저장 용량이 부족하면 오래된 버전을 다시 표시하지 않는다.
    try { sessionStorage.removeItem(prefix + item.key); } catch { /* 메모리만 유지 */ }
  }
  notify();
}

export function discardRecovery(key: string) {
  erase(key);
  notify();
}

export function recoveryTitle(item: Entry) {
  if (item.kind === "document") return item.draft.content.title || "제목 없는 문서";
  if (item.kind === "chat") return item.text.trim().slice(0, 80) || item.files[0]?.name || "미전송 메시지";
  if (item.kind === "upload") return item.files[0]?.name ?? "채팅 첨부";
  return item.input.title;
}

export function reselectFile(item: Entry, id: string, file: File) {
  const meta = item.files.find(row => row.id === id);
  if (!meta || getRecovery(item.key) !== item || meta.name !== file.name || meta.size !== file.size ||
      meta.lastModified !== file.lastModified) return false;
  const files = recoveryFiles(item.key);
  files.set(id, file);
  putRecovery({ ...item }, files);
  return true;
}
