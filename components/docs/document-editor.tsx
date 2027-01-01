"use client";

import { getRecovery, discardRecovery, putRecovery, type DocumentDraft } from "@/lib/recovery/store";
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { ProjectDocument } from "@/lib/types";
import type { DocumentContentInput } from "@/lib/supabase/repositories/documents";
import type { DocumentSaveResult } from "@/lib/supabase/hooks/use-supabase-documents";
import { DOCUMENT_KIND_LABELS, DOCUMENT_TITLE_MAX_LENGTH } from "@/lib/documents";
import { formatRelativeTime } from "@/lib/format";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { segmentedGroup, segmentedItem, secondaryButtonSm } from "@/components/ui/button-styles";
import dynamic from "next/dynamic";

// 문서 목록과 입력 화면에서는 마크다운 렌더러를 내려받지 않는다.
const MarkdownView = dynamic(() => import("./markdown-view").then(module => module.MarkdownView), {
  loading: () => <p role="status" className="py-3 text-sm text-zinc-500">미리보기를 준비하는 중…</p>,
});

/** 입력이 멈추고 이만큼 지나면 저장한다. */
const AUTOSAVE_DELAY_MS = 800;
const UNTITLED = "제목 없는 문서";

type Mode = "edit" | "preview";
type SaveState =
  | { status: "saved" | "dirty" | "saving" }
  | { status: "error"; message: string }
  | { status: "conflict"; latest: ProjectDocument | null };

interface DocumentEditorProps {
  document: ProjectDocument;
  draftKey: string;
  onSave: (input: DocumentContentInput, expectedUpdatedAt: string, force?: boolean) => Promise<DocumentSaveResult>;
  onRequestDelete: (updatedAt: string) => void;
  /** 방금 만든 문서는 바로 쓸 수 있게 편집으로 연다. 기존 문서는 본문이 있으면 미리보기로. */
  startInEdit?: boolean;
}

const sameContent = (a: DocumentContentInput, b: DocumentContentInput) => a.title === b.title && a.body === b.body;
const normalize = (draft: DocumentContentInput): DocumentContentInput => ({
  title: draft.title.trim() || UNTITLED,
  body: draft.body,
});

type SavedContent = { content: DocumentContentInput; updatedAt: string };
function readDraft(key: string) {
  const item = getRecovery(key);
  return item?.kind === "document" ? item.draft : undefined;
}

function rememberDraft(key: string, draft: DocumentDraft, stage: "draft" | "body" | "conflict" = "draft") {
  const [user, project, target] = key.split(":");
  putRecovery({ key, kind: "document", user, project, target, draft, modified: Date.now(), stage, files: [] });
}

export function discardDocumentDraft(key: string) {
  discardRecovery(key);
}

/**
 * 문서 하나의 편집기. 문서를 바꾸면 key로 새로 그려진다.
 * 입력이 멈추면 자동 저장하고, 그 사이 다른 사람이 먼저 고쳤으면(낙관적 잠금) 자동 저장을 멈추고 고르게 한다.
 */
export function DocumentEditor({ document, draftKey, onSave, onRequestDelete, startInEdit = false }: DocumentEditorProps) {
  const [remembered] = useState(() => readDraft(draftKey));
  const [mode, setMode] = useState<Mode>(remembered || startInEdit || !document.body ? "edit" : "preview");
  const [draft, setDraft] = useState<DocumentContentInput>(remembered?.content ?? { title: document.title, body: document.body });
  const changed = remembered && remembered.base.updatedAt !== document.updatedAt && !sameContent(document, normalize(remembered.content));
  const [saveState, setSaveState] = useState<SaveState>(changed ? { status: "conflict", latest: document } : { status: remembered ? "dirty" : "saved" });

  // 저장 흐름은 렌더와 상관없이 최신 값을 봐야 해서 ref로 들고 있는다.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const savedRef = useRef<SavedContent>(remembered?.base ?? {
    content: { title: document.title, body: document.body },
    updatedAt: document.updatedAt,
  });
  const inFlightRef = useRef(false);
  const mountedRef = useRef(false);
  const blockedRef = useRef(Boolean(changed)); // 충돌 안내 중에는 자동 저장하지 않는다.
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  function updateDraft(content: DocumentContentInput) {
    if (sameContent(normalize(content), savedRef.current.content) && !inFlightRef.current && !blockedRef.current) {
      discardDocumentDraft(draftKey);
      setSaveState({ status: "saved" });
    } else {
      rememberDraft(draftKey, { content, base: savedRef.current });
    }
    draftRef.current = content;
    setDraft(content);
  }

  async function save(force = false) {
    if (inFlightRef.current || (blockedRef.current && !force)) return;
    const content = normalize(draftRef.current);
    if (!force && sameContent(content, savedRef.current.content)) {
      setSaveState({ status: "saved" });
      return;
    }
    inFlightRef.current = true;
    setSaveState({ status: "saving" });
    const base = savedRef.current;
    const result = await onSaveRef.current(content, force && saveState.status === "conflict" && saveState.latest ? saveState.latest.updatedAt : base.updatedAt, force).catch((): DocumentSaveResult => ({
      status: "error", message: "문서를 저장하지 못했습니다.",
    }));
    inFlightRef.current = false;

    const saved = result.status === "saved" ? result.document
      : result.status === "conflict" && result.latest && sameContent(result.latest, content) ? result.latest : null;
    if (saved) {
      blockedRef.current = false;
      savedRef.current = { content, updatedAt: saved.updatedAt };
      const pending = readDraft(draftKey);
      if (pending?.base === base) {
        if (sameContent(normalize(pending.content), content)) discardDocumentDraft(draftKey);
        else rememberDraft(draftKey, { ...pending, base: savedRef.current });
      }
      if (!mountedRef.current) return;
      // 저장하는 동안 더 입력했으면 이어서 한 번 더.
      if (!sameContent(normalize(draftRef.current), content)) void save();
      else setSaveState({ status: "saved" });
    } else if (result.status === "conflict") {
      const pending = readDraft(draftKey);
      if (pending) rememberDraft(draftKey, pending, "conflict");
      blockedRef.current = true;
      setSaveState({ status: "conflict", latest: result.latest });
    } else if (result.status === "error") {
      const pending = readDraft(draftKey);
      if (pending) rememberDraft(draftKey, pending, "body");
      setSaveState({ status: "error", message: result.message });
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (blockedRef.current || sameContent(normalize(draft), savedRef.current.content)) return;
    setSaveState((prev) => (prev.status === "saving" ? prev : { status: "dirty" }));
    const timer = window.setTimeout(() => void saveRef.current(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (readDraft(draftKey)) void saveRef.current();
    };
  }, [draftKey]);

  function loadLatest(latest: ProjectDocument) {
    blockedRef.current = false;
    savedRef.current = { content: { title: latest.title, body: latest.body }, updatedAt: latest.updatedAt };
    discardDocumentDraft(draftKey);
    setDraft({ title: latest.title, body: latest.body });
    setSaveState({ status: "saved" });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span className="rounded-md bg-surface-hairline px-2 py-0.5 text-zinc-400">{DOCUMENT_KIND_LABELS[document.kind]}</span>
          <SaveStatus state={saveState} updatedAt={savedRef.current.updatedAt} />
        </div>
        <div className="flex items-center gap-2">
          <div className={segmentedGroup}>
            <SegmentedIndicator value={mode} />
            {(["edit", "preview"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                aria-pressed={mode === value}
                className={`relative ${segmentedItem} border-transparent ${
                  mode === value ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <span className="relative">{value === "edit" ? "편집" : "미리보기"}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => onRequestDelete(savedRef.current.updatedAt)} disabled={saveState.status === "saving" || saveState.status === "conflict"} aria-label="문서 삭제" className={secondaryButtonSm}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {remembered && saveState.status === "dirty" && <p role="status" className="text-xs text-zinc-400">이 탭에서 작성한 초안을 복구했습니다.</p>}
      {saveState.status === "conflict" && (
        <div
          role="alert"
          className="flex animate-content-in flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-300"
        >
          <span>
            {saveState.latest
              ? "다른 사람이 먼저 이 문서를 고쳤습니다. 어느 내용을 남길지 골라주세요."
              : "다른 사람이 이 문서를 삭제했습니다. 지금 입력한 내용은 저장되지 않습니다."}
          </span>
          {saveState.latest && <details className="min-w-0">
            <summary>서버 최신본 확인 · {saveState.latest.title}</summary>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{saveState.latest.body}</pre>
          </details>}
          {saveState.latest && (
            <span className="flex gap-2">
              <button type="button" onClick={() => loadLatest(saveState.latest!)} className={secondaryButtonSm}>
                최신 내용 불러오기
              </button>
              <button type="button" onClick={() => void save(true)} className={secondaryButtonSm}>
                내 내용으로 덮어쓰기
              </button>
            </span>
          )}
        </div>
      )}
      {saveState.status === "error" && (
        <p role="alert" className="animate-content-in rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          {saveState.message}{" "}
          <button type="button" onClick={() => void save()} className="underline underline-offset-2">
            다시 저장
          </button>
        </p>
      )}

      <input
        value={draft.title}
        onChange={(event) => updateDraft({ ...draftRef.current, title: event.target.value })}
        maxLength={DOCUMENT_TITLE_MAX_LENGTH}
        placeholder={UNTITLED}
        aria-label="문서 제목"
        className="w-full bg-transparent text-[28px] font-medium leading-tight tracking-[-0.02em] text-zinc-50 placeholder:text-zinc-600 focus:outline-none"
      />

      {mode === "edit" ? (
        <textarea
          value={draft.body}
          onChange={(event) => updateDraft({ ...draftRef.current, body: event.target.value })}
          placeholder="마크다운으로 작성하세요. ## 제목, - 목록, - [ ] 체크박스, | 표 | 를 쓸 수 있습니다."
          aria-label="문서 본문"
          spellCheck={false}
          className="min-h-[60vh] w-full flex-1 animate-content-in resize-none rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 font-mono text-sm leading-7 text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
        />
      ) : (
        <div className="min-h-[60vh] animate-content-in rounded-xl border border-zinc-800 bg-zinc-900/40 p-5">
          <MarkdownView source={draft.body} />
        </div>
      )}
    </div>
  );
}

const SAVE_LABELS: Record<Exclude<SaveState["status"], "saved">, string> = {
  dirty: "입력 중",
  saving: "저장 중…",
  conflict: "저장 멈춤",
  error: "저장 실패",
};

function SaveStatus({ state, updatedAt }: { state: SaveState; updatedAt: string }) {
  const label = state.status === "saved" ? `저장됨 · ${formatRelativeTime(updatedAt)}` : SAVE_LABELS[state.status];
  return <span aria-live="polite">{label}</span>;
}
