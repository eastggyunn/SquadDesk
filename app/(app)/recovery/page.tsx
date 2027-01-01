"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, FileText, Inbox, MessageSquare, Paperclip, RotateCw, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { primaryButtonSm, secondaryButtonSm, segmentedGroup } from "@/components/ui/button-styles";
import { DeleteConfirmModal } from "@/components/kanban/delete-confirm-modal";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { uploadAttachment } from "@/lib/supabase/repositories/attachments";
import { readyWork } from "@/lib/recovery/work";
import { checkRecovery, type Review } from "@/lib/recovery/check";
import {
  discardRecovery, emptySnapshot, getRecovery, memoryOnly, recoveryFiles, recoverySnapshot,
  recoveryTitle, reselectFile, subscribeRecovery, type Entry,
} from "@/lib/recovery/store";

const labels = { task: "작업", bug: "버그", document: "문서", chat: "채팅", upload: "채팅 첨부" };
const stages = { draft: "미전송 초안", body: "본문 저장 실패", attachment: "첨부 대기", publish: "게시 대기", conflict: "버전 충돌" };
const filters = ["전체", "이어 쓰기", "파일 필요", "확인 필요"];

function personal(item: Entry) {
  if (item.kind === "document") return [item.draft.content.title, item.draft.content.body].join("\n");
  if (item.kind === "task") return [item.input.title, item.input.description, item.input.status].join("\n");
  if (item.kind === "bug") return [item.input.title, item.input.reproductionSteps, item.input.status, item.input.consoleLog].join("\n");
  return recoveryTitle(item);
}

function missingFiles(item: Entry, review?: Review) {
  const files = recoveryFiles(item.key);
  return (review?.work ?? item).files.filter(meta => !files.has(meta.id));
}

function group(item: Entry, review?: Review) {
  if (!review || review.status !== "ready") return 3;
  return missingFiles(item, review).length ? 2 : 1;
}

export default function RecoveryPage() {
  const router = useRouter();
  const { projects, setActiveProjectId } = useActiveProject();
  const items = useSyncExternalStore(subscribeRecovery, recoverySnapshot, emptySnapshot);
  const [filter, setFilter] = useState(0);
  const [remove, setRemove] = useState<Entry>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [reviews, setReviews] = useState(new Map<Entry, Review>());
  const [retry, setRetry] = useState(0);

  function receive(item: Entry, result: Review) {
    if (getRecovery(item.key) !== item) return;
    if (result.status === "denied" || result.status === "complete") {
      discardRecovery(item.key);
      return;
    }
    setReviews(prev => new Map(prev).set(item, result));
  }

  useEffect(() => {
    let active = true;
    const queue = items.slice();
    setReviews(prev => new Map([...prev].filter(([entry]) => items.includes(entry))));
    async function worker() {
      while (active && queue.length) {
        const item = queue.shift()!;
        const review = await checkRecovery(item).catch((): Review => ({ status: "offline" }));
        if (active) receive(item, review);
      }
    }
    for (let i = 0; i < Math.min(3, items.length); i++) void worker();
    return () => { active = false; };
  }, [items, retry]);

  async function resume(item: Entry) {
    if (busy) return;
    setBusy(item.key);
    setError("");
    try {
      const result = await checkRecovery(item);
      if (getRecovery(item.key) !== item) return;
      receive(item, result);
      if (result.status !== "ready" && !(item.kind === "document" && result.status === "changed")) return;
      if (missingFiles(item, result).length) return;
      let href: string;
      if (item.kind === "upload") {
        const info = item.files[0];
        const file = recoveryFiles(item.key).get(info.id);
        if (!file) return;
        await uploadAttachment(getBrowserSupabaseClient(), { id: info.id, projectId: item.project,
          uploadedBy: item.user, targetId: item.message, targetType: "chat_message", file });
        discardRecovery(item.key);
        href = "/chat?" + new URLSearchParams({ channel: item.target, message: item.message });
      } else if (item.kind === "chat") {
        href = "/chat?" + new URLSearchParams({ channel: item.target, ...(item.thread && { thread: item.thread }) });
      } else if (item.kind === "document") {
        href = "/docs?doc=" + encodeURIComponent(item.target);
      } else if (result.work) {
        readyWork.set(item.key, result.work);
        href = (item.kind === "task" ? "/kanban" : "/bugs") + "?recover=" + encodeURIComponent(item.key);
      } else return;
      if (item.project !== "demo") setActiveProjectId(item.project);
      router.push(href);
    } catch {
      setError("복구를 완료하지 못했습니다. 연결과 프로젝트 접근 권한을 확인하고 다시 시도해 주세요.");
    } finally { setBusy(""); }
  }

  const visible = items.filter(item => !filter || group(item, reviews.get(item)) === filter);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <PageHeader title="저장 복구함" description="이 탭에서 저장하지 못한 내용입니다. 탭을 닫으면 복구할 수 없고 새로고침하면 원본 파일을 다시 선택해야 합니다."
        action={<button className={secondaryButtonSm} disabled={Boolean(busy)} onClick={() => { setRetry(n => n+1); setError(""); }}>
          <RotateCw size={14} />다시 확인
        </button>} />
      <div role="group" aria-label="복구 상태" className={segmentedGroup + " max-w-full"}>
        <SegmentedIndicator value={String(filter)} />
        {filters.map((text,i) => <button type="button" key={text} onClick={() => setFilter(i)} aria-pressed={filter === i}
          className="motion-segment relative whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200 aria-pressed:text-zinc-50 sm:px-3 sm:text-sm">{text}</button>)}
      </div>
      {memoryOnly() && <p role="alert" className="text-sm text-amber-400">탭 저장소를 사용할 수 없습니다. 새로고침하기 전에 복구해 주세요.</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {!visible.length && <div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-800 px-4 py-16 text-sm text-zinc-400">
        <Inbox size={30} strokeWidth={1.5} />
        {items.length ? "이 상태의 기록이 없습니다." : "복구를 기다리는 기록이 없습니다."}
      </div>}
      <ul className="space-y-3">
        {visible.map(item => {
          const review = reviews.get(item);
          const missing = missingFiles(item, review);
          const Icon = item.kind === "chat" ? MessageSquare : item.kind === "upload" ? Paperclip : FileText;
          const project = item.project === "demo" ? "데모" : projects.find(p => p.id === item.project)?.name;
          if (!project) return null;
          const changed = review?.status === "changed";
          const ready = review?.status === "ready" || (changed && item.kind === "document");
          const status = !review ? "확인 중…" : changed ? "서버에서 변경됨" : review.status === "missing" ? "삭제 또는 보관됨"
            : review.status === "offline" ? "서버 확인 실패" : missing.length ? "파일 다시 선택" :
              item.kind === "document" && item.stage === "draft" ? "저장 전 초안" : stages[item.stage];
          return <li key={item.key} className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <Icon size={15} className="text-cyan-400" />{labels[item.kind]}{item.kind === "chat" && item.thread ? " 답글" : ""}
              <span className="max-w-full truncate">· {project}</span>
              <time className="tabular-nums" dateTime={new Date(item.modified).toISOString()}>{new Date(item.modified).toLocaleString("ko-KR")}</time>
              <span className="ml-auto rounded-md bg-zinc-800 px-2 py-1 text-zinc-200">{status}</span>
            </div>
            <h2 className="break-words text-base font-medium text-zinc-100">{recoveryTitle(item)}</h2>
            {missing.length > 0 && ready && <p className="text-xs text-zinc-400">
              {stages[item.stage]} · 원본 파일 {missing.length}개만 다시 선택해 주세요.
            </p>}
            {(changed || review?.status === "missing") && <>
              <p className="text-sm text-amber-400">{changed ? "서버 버전이 달라 자동으로 덮어쓰지 않습니다." : "원본을 열 수 없습니다. 필요한 내용을 복사해 두세요."}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {[review.mine ?? personal(item), review.latest].map((value,i) => value && <div key={i} className="min-w-0 rounded-xl bg-zinc-950/60 p-3 text-sm">
                  <strong className="text-zinc-300">{i ? "서버 내용" : "내 초안"}</strong>
                  <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-zinc-400">{value}</p>
                </div>)}
              </div>
            </>}
            {ready && missing.map(file => <label key={file.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-zinc-700 p-3 text-xs text-zinc-300">
              <span className="break-all">{file.name} · {file.size.toLocaleString()}바이트</span>
              <input className="max-w-full file:mr-2 file:rounded-md file:bg-zinc-800 file:px-3 file:py-2 file:text-zinc-100"
                type="file" aria-label={file.name + " 다시 선택"} onChange={e => {
                  const selected = e.target.files?.[0];
                  if (!selected) return;
                  const selectedOriginal = reselectFile(item, file.id, selected);
                  if (selectedOriginal && filter === 2 && missing.length === 1) setFilter(0);
                  setError(selectedOriginal ? "" : "처음 첨부한 원본과 파일명, 크기, 수정 시각이 같은 파일을 선택해 주세요.");
                  e.target.value = "";
                }} />
            </label>)}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className={secondaryButtonSm} disabled={Boolean(busy)} onClick={() => setRemove(item)}><Trash2 size={14} />초안 버리기</button>
              {changed && (item.kind === "task" || item.kind === "bug") && item.target &&
                <button type="button" className={secondaryButtonSm} disabled={Boolean(busy)} onClick={() => {
                  setActiveProjectId(item.project);
                  router.push((item.kind === "task" ? "/kanban?task=" : "/bugs?bug=") + encodeURIComponent(item.target!));
                }}>서버 원본 열기<ArrowUpRight size={14} /></button>}
              {ready && <button type="button" className={primaryButtonSm} disabled={Boolean(busy) || missing.length > 0} onClick={() => void resume(item)}>
                {busy === item.key ? "확인 중…" : item.kind === "upload" ? "파일만 다시 올리기" : changed ? "문서에서 비교" : item.kind === "chat" ? "입력창에 복원" : "편집기 열기"}
                <ArrowUpRight size={14} />
              </button>}
            </div>
          </li>;
        })}
      </ul>
      <DeleteConfirmModal open={Boolean(remove)} description="이 복구 기록을 버릴까요?" confirmLabel="초안 버리기"
        helperText="이미 저장된 본문과 파일은 유지됩니다." onCancel={() => setRemove(undefined)}
        onConfirm={() => { if (remove && getRecovery(remove.key) === remove) discardRecovery(remove.key); setRemove(undefined); }} />
    </div>
  );
}
