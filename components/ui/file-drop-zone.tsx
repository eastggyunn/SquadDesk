"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "framer-motion";
import { ArrowUp, Check, RotateCw, X } from "lucide-react";
import { easeOut, ITEM_FADE, motionActive, SPRING } from "@/lib/motion";

/** 완료 표시를 보여 준 뒤 처음 모습으로 돌아가기까지(ms). */
const DONE_MS = 1400;
const RING_RADIUS = 17;

export interface DropZoneItem {
  id: string;
  name: string;
  status: "uploading" | "done" | "error";
  /** 0~100 */
  percent: number;
  error?: string;
  retryable: boolean;
}

export interface DropZoneBatch {
  /** 새로 넣을 때마다 바뀐다 — 지난 결과를 닫은 뒤 새 묶음이 오면 다시 보인다. */
  key: number;
  items: DropZoneItem[];
  /** 실제로 서버에 올리는 중인지(데모는 넣는 즉시 끝나 "첨부했어요"로 보인다). */
  isRealUpload: boolean;
}

interface FileDropZoneProps {
  onFiles: (files: FileList) => void;
  /** 없으면 눌러도 파일 고르기 창을 열지 않는다(채워진 에셋 카드처럼 안에 다른 버튼이 있을 때). */
  onClick?: () => void;
  /** compact: 카드 한 줄 크기(원이 왼쪽, 글이 오른쪽). 대시보드 통합 에셋 카드가 쓴다. */
  variant?: "default" | "compact";
  /** 주면 아무 일 없을 때(idle) 안내 글 대신 이 내용을 그린다 — 끌고 오거나 올리는 동안에만 드롭존 모습이 된다. */
  children?: ReactNode;
  className?: string;
  label: string;
  hint: string;
  disabled?: boolean;
  /** 마지막으로 넣은 파일들의 업로드 상태. 드롭존이 이 값으로 진행률·완료·실패를 그린다. */
  batch?: DropZoneBatch | null;
  /** 실패한 파일을 다시 올린다(다시 올릴 수 있는 실패가 있을 때만 버튼이 보인다). */
  onRetry?: () => void;
}

type Phase = "idle" | "over" | "busy" | "done" | "error";

function describeFiles(names: string[]) {
  return names.length === 1 ? names[0] : `${names[0]} 외 ${names.length - 1}개`;
}

export function FileDropZone({
  onFiles,
  onClick,
  variant = "default",
  children,
  className = "",
  label,
  hint,
  disabled = false,
  batch,
  onRetry,
}: FileDropZoneProps) {
  const isCompact = variant === "compact";
  const [isOver, setIsOver] = useState(false);
  /** 사용자가 닫았거나 완료 표시가 끝난 묶음 — 다음 묶음이 올 때까지 처음 모습으로 돌아간다. */
  const [dismissedKey, setDismissedKey] = useState<number | null>(null);
  const dragDepth = useRef(0);
  const progress = useMotionValue(0);
  const percentText = useTransform(progress, (value) => `${Math.round(value * 100)}%`);

  const items = batch && batch.key !== dismissedKey ? batch.items : [];
  const uploadingCount = items.filter((item) => item.status === "uploading").length;
  const failed = items.filter((item) => item.status === "error");
  const batchPhase: Phase =
    items.length === 0 ? "idle" : uploadingCount > 0 ? "busy" : failed.length > 0 ? "error" : "done";
  const phase: Phase = isOver ? "over" : batchPhase;
  // 여러 파일이면 파일마다의 진행률을 평균 낸다(끝난 파일은 100).
  const target = items.length ? items.reduce((sum, item) => sum + item.percent, 0) / items.length / 100 : 0;

  // 원 둘레는 진행률을 부드럽게 따라간다(조각조각 오는 업로드 이벤트가 뚝뚝 끊겨 보이지 않게).
  useEffect(() => {
    const value = phase === "busy" || phase === "done" ? target : 0;
    if (!motionActive()) { progress.jump(value); return; }
    const controls = animate(progress, value, { duration: 0.54, ease: easeOut });
    return () => controls.stop();
  }, [phase, target, progress]);

  const batchKey = batch?.key ?? null;
  useEffect(() => {
    if (phase !== "done" || batchKey === null) return;
    const timer = window.setTimeout(() => setDismissedKey(batchKey), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, batchKey]);

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (disabled || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setIsOver(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (disabled) return;
    event.preventDefault();
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsOver(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setIsOver(false);
    if (disabled || event.dataTransfer.files.length === 0) return;
    const files = event.dataTransfer.files;
    onFiles(files);
  }

  const names = describeFiles(items.map((item) => item.name));
  const retryable = failed.some((item) => item.retryable) && onRetry;
  const message =
    phase === "over"
      ? { key: "over", title: "여기에 놓으세요", sub: hint }
      : phase === "busy"
      ? {
          key: "busy",
          title: `${names} ${batch?.isRealUpload ? "업로드 중" : "추가하는 중"}`,
          sub: items.length > 1 ? `${items.length - uploadingCount}/${items.length}개 완료` : null,
        }
      : phase === "done"
      ? { key: "done", title: batch?.isRealUpload ? "업로드 완료" : "첨부했어요", sub: names }
      : phase === "error"
      ? {
          key: "error",
          title: failed.length === items.length ? "업로드하지 못했어요" : `${items.length}개 중 ${failed.length}개 실패`,
          sub: failed.length === 1 ? failed[0].error ?? failed[0].name : describeFiles(failed.map((item) => item.name)),
        }
      : { key: "idle", title: label, sub: hint };

  const isActive = phase === "over";
  const showIdleChildren = phase === "idle" && children !== undefined;
  const isClickable = Boolean(onClick) && !disabled;
  const circleTone =
    phase === "done" ? "bg-emerald-500/15" : phase === "error" ? "bg-red-500/15" : isActive ? "bg-cyan-500/15" : "bg-zinc-800";

  return (
    <div
      role={isClickable ? "button" : undefined}
      tabIndex={isClickable ? 0 : undefined}
      aria-disabled={disabled || undefined}
      aria-label={isClickable ? label : undefined}
      onClick={() => isClickable && onClick?.()}
      onKeyDown={(event) => {
        if (isClickable && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onClick?.();
        }
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex rounded-lg transition-colors duration-200 ${
        isCompact
          ? "min-h-[68px] items-center gap-3 border p-3 text-left"
          : "flex-col items-center gap-2 border-2 border-dashed px-4 py-5 text-center"
      } ${
        disabled
          ? "cursor-not-allowed border-zinc-700 bg-zinc-950/50 opacity-50"
          : isActive
          ? "cursor-copy border-cyan-500/60 bg-zinc-900"
          : phase === "error"
          ? `border-red-500/40 bg-red-500/[0.04] ${isClickable ? "cursor-pointer" : ""}`
          : isCompact
          ? `border-transparent bg-zinc-950/50 ${isClickable ? "cursor-pointer hover:border-cyan-500/40 hover:bg-zinc-900" : ""}`
          : "cursor-pointer border-zinc-700 bg-zinc-950/50 hover:border-cyan-500/50 hover:bg-zinc-900"
      } ${className}`}
    >
      {showIdleChildren ? (
        children
      ) : (
      <>
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
        <span
          className={`absolute inset-0 rounded-full transition-colors duration-200 ${circleTone}`}
        />
        {phase === "busy" && (
          <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90 text-cyan-400" aria-hidden="true">
            <motion.circle
              cx="20"
              cy="20"
              r={RING_RADIUS}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              style={{ pathLength: progress }}
            />
          </svg>
        )}
        <AnimatePresence mode="popLayout" initial={false}>
          {phase === "done" || phase === "error" ? (
            <motion.span
              key={phase}
              {...ITEM_FADE}
              exit={{ opacity: 0, transition: SPRING.exit }}
              className={`relative ${phase === "done" ? "text-emerald-400" : "text-red-400"}`}
            >
              {phase === "done" ? <Check className="h-5 w-5" strokeWidth={2.5} /> : <X className="h-5 w-5" strokeWidth={2.5} />}
            </motion.span>
          ) : phase === "busy" ? (
            <motion.span
              key="percent"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: SPRING.exit }}
              className="relative text-[10px] font-medium tabular-nums text-zinc-300"
            >
              {percentText}
            </motion.span>
          ) : (
            <motion.span
              key="arrow"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4, transition: SPRING.exit }}
              transition={SPRING.popover}
              className={`relative transition-colors duration-200 ${isActive ? "text-cyan-400" : "text-zinc-500"}`}
            >
              <ArrowUp className="h-5 w-5" />
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* 안내 글은 상태가 바뀔 때마다 위로 살짝 흐려지며 갈아 끼운다. 높이는 두 줄로 고정해 칸이 출렁이지 않게 한다. */}
      <div className={`relative h-9 ${isCompact ? "min-w-0 flex-1" : "w-full"}`} aria-live="polite">
        <AnimatePresence initial={false}>
          <motion.div
            key={message.key}
            {...ITEM_FADE}
            exit={{ opacity: 0, transition: SPRING.exit }}
            className={`absolute inset-x-0 ${isCompact ? "inset-y-0 flex flex-col justify-center" : "top-0"}`}
          >
            <p className={`truncate text-sm ${phase === "error" ? "text-red-400" : "text-zinc-300"}`}>{message.title}</p>
            {message.sub && <p className="truncate text-xs text-zinc-600">{message.sub}</p>}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 실패하면 다시 시도·닫기를 고를 수 있다(누르면 파일 고르기 창이 열리지 않게 막는다). */}
      <AnimatePresence initial={false}>
        {phase === "error" && batch && (
          <motion.div
            key="error-actions"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: SPRING.exit }}
            transition={SPRING.popover}
            className="flex shrink-0 items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
          >
            {retryable && (
              <button
                type="button"
                onClick={onRetry}
                className="flex items-center gap-1 rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-400 transition-[background-color,transform] duration-150 hover:bg-red-500/10 motion-control-press"
              >
                <RotateCw className="h-3 w-3" />
                다시 시도
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedKey(batch.key)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-500 transition-[color,transform] duration-150 hover:text-zinc-300 motion-control-press"
            >
              닫기
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      </>
      )}

    </div>
  );
}
