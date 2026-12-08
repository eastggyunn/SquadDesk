"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { ArrowUp, Check, FileText, RotateCw, X } from "lucide-react";
import { DROPDOWN_SPRING, EASE_OUT, SPRING } from "@/lib/motion";

/** 끌고 오는 동안 파일 칩이 커서를 따라오는 스프링(살짝 늦게 따라와 손에 든 느낌). */
const FOLLOW_SPRING = { stiffness: 520, damping: 38, mass: 0.6 };
/** 놓은 칩이 원 안으로 빨려 들어가는 스프링. */
const ABSORB_SPRING = { type: "spring", stiffness: 380, damping: 30 } as const;
/** 칩이 원으로 들어가는 동안(ms) — 그동안은 결과가 이미 나왔어도 진행 중으로 보여 동작이 끊기지 않게 한다. */
const ABSORB_MS = 450;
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

/**
 * 파일 드롭존 — DesignBookmark "File drop"(Pro)을 영상으로 보고 옮겼다.
 * 끌고 들어오면 칸이 밝아지며 살짝 커지고, 기울어진 파일 칩이 커서를 따라온다.
 * 놓으면 칩이 똑바로 서며 가운데 원으로 빨려 들어가고, 원 둘레가 실제 업로드 진행률만큼 차오른다.
 * 다 올라가면 체크가 톡 튀어나오고, 실패하면 칸이 짧게 떨리며 이유와 다시 시도 버튼을 보여 준다.
 * 업로드 상태는 이 칸 한 곳에서 보여 준다(목록에는 실패한 파일 표시만 남는다).
 */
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
  const [isAbsorbing, setIsAbsorbing] = useState(false);
  const [dragLabel, setDragLabel] = useState("");
  /** 사용자가 닫았거나 완료 표시가 끝난 묶음 — 다음 묶음이 올 때까지 처음 모습으로 돌아간다. */
  const [dismissedKey, setDismissedKey] = useState<number | null>(null);
  const zoneRef = useRef<HTMLDivElement>(null);
  const circleRef = useRef<HTMLDivElement>(null);
  const dragDepth = useRef(0);
  const absorbTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(absorbTimer.current), []);
  /** 끄는 동안 칸의 위치 — dragover마다 다시 재지 않도록 들어올 때 한 번 잰다. */
  const zoneRect = useRef<DOMRect | null>(null);

  const chipX = useSpring(0, FOLLOW_SPRING);
  const chipY = useSpring(0, FOLLOW_SPRING);
  const chipScale = useMotionValue(1);
  const chipRotate = useMotionValue(-8);
  const chipOpacity = useMotionValue(1);
  const shakeX = useMotionValue(0);
  const progress = useMotionValue(0);
  const percentText = useTransform(progress, (value) => `${Math.round(value * 100)}%`);

  const items = batch && batch.key !== dismissedKey ? batch.items : [];
  const uploadingCount = items.filter((item) => item.status === "uploading").length;
  const failed = items.filter((item) => item.status === "error");
  const batchPhase: Phase =
    items.length === 0 ? "idle" : uploadingCount > 0 ? "busy" : failed.length > 0 ? "error" : "done";
  const phase: Phase = isOver ? "over" : isAbsorbing && batchPhase !== "idle" ? "busy" : batchPhase;
  // 여러 파일이면 파일마다의 진행률을 평균 낸다(끝난 파일은 100).
  const target = items.length ? items.reduce((sum, item) => sum + item.percent, 0) / items.length / 100 : 0;

  // 원 둘레는 진행률을 부드럽게 따라간다(조각조각 오는 업로드 이벤트가 뚝뚝 끊겨 보이지 않게).
  useEffect(() => {
    const controls = animate(progress, phase === "busy" || phase === "done" ? target : 0, {
      duration: 0.35,
      ease: EASE_OUT,
    });
    return () => controls.stop();
  }, [phase, target, progress]);

  const batchKey = batch?.key ?? null;
  useEffect(() => {
    if (phase !== "done" || batchKey === null) return;
    const timer = window.setTimeout(() => setDismissedKey(batchKey), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [phase, batchKey]);

  // 실패로 바뀌는 순간 칸이 좌우로 짧게 떤다.
  useEffect(() => {
    if (phase !== "error") return;
    animate(shakeX, [0, -6, 5, -3, 2, 0], { duration: 0.4, ease: "easeOut" });
  }, [phase, shakeX]);

  function pointIn(event: DragEvent) {
    const rect = zoneRect.current ?? zoneRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (disabled || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    if (isOver) return;
    zoneRect.current = zoneRef.current!.getBoundingClientRect();
    const { x, y } = pointIn(event);
    chipX.jump(x);
    chipY.jump(y);
    chipScale.set(1);
    chipRotate.set(-8);
    chipOpacity.set(1);
    // 끄는 동안에는 파일 이름을 읽을 수 없어 개수만 보인다.
    const count = event.dataTransfer.items.length;
    setDragLabel(count > 1 ? `파일 ${count}개` : "파일");
    setIsOver(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (disabled) return;
    event.preventDefault();
    const { x, y } = pointIn(event);
    chipX.set(x);
    chipY.set(y);
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsOver(false);
  }

  function playAbsorb(names: string[]) {
    setDragLabel(describeFiles(names));
    setIsAbsorbing(true);
    window.clearTimeout(absorbTimer.current);
    absorbTimer.current = window.setTimeout(() => setIsAbsorbing(false), ABSORB_MS);
    const zone = zoneRef.current!.getBoundingClientRect();
    const circle = circleRef.current!.getBoundingClientRect();
    // 칩이 똑바로 서며 원 가운데로 줄어든다.
    chipX.set(circle.left + circle.width / 2 - zone.left);
    chipY.set(circle.top + circle.height / 2 - zone.top);
    animate(chipRotate, 0, ABSORB_SPRING);
    animate(chipScale, 0.3, ABSORB_SPRING);
    animate(chipOpacity, 0, { duration: 0.25, delay: 0.12, ease: "easeIn" });
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setIsOver(false);
    if (disabled || event.dataTransfer.files.length === 0) return;
    const files = event.dataTransfer.files;
    playAbsorb(Array.from(files, (file) => file.name));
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
    <motion.div
      ref={zoneRef}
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
      animate={{ scale: isActive ? 1.02 : 1 }}
      transition={SPRING.popover}
      style={{ x: shakeX }}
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
      <div ref={circleRef} className="relative flex h-10 w-10 shrink-0 items-center justify-center">
        <motion.span
          animate={{ y: isActive ? -2 : 0, scale: isActive ? 1.08 : 1 }}
          transition={SPRING.popover}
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
              initial={{ scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0, transition: SPRING.exit }}
              transition={DROPDOWN_SPRING.check}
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
            initial={{ opacity: 0, y: 6, filter: "blur(2px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6, filter: "blur(2px)", transition: SPRING.exit }}
            transition={SPRING.popover}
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
                className="flex items-center gap-1 rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-400 transition-[background-color,transform] duration-150 hover:bg-red-500/10 active:scale-[0.97]"
              >
                <RotateCw className="h-3 w-3" />
                다시 시도
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedKey(batch.key)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-500 transition-[color,transform] duration-150 hover:text-zinc-300 active:scale-[0.97]"
            >
              닫기
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      </>
      )}

      {(isOver || isAbsorbing) && (
        <motion.div
          aria-hidden="true"
          style={{ x: chipX, y: chipY, scale: chipScale, rotate: chipRotate, opacity: chipOpacity }}
          className="pointer-events-none absolute left-0 top-0 z-10"
        >
          {/* 칩의 가운데가 커서(또는 원 가운데)에 오게 한다. */}
          <div className="flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-900 shadow-xl">
            <FileText className="h-3.5 w-3.5 text-zinc-500" />
            <span className="max-w-[160px] truncate">{dragLabel}</span>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}
