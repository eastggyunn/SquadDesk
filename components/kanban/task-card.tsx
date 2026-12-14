"use client";

import { forwardRef, useState, type DragEvent, type PointerEvent } from "react";
import { motion } from "framer-motion";
import { Bone, ChevronLeft, ChevronRight, Clock, Figma, Paperclip } from "lucide-react";
import type { Task } from "@/lib/types";
import { LIST_MOTION } from "@/lib/motion";
import { getAvatarColor } from "@/lib/avatar-color";
import { daysLate } from "@/lib/work-dates";
import { todayString } from "@/lib/sprint-utils";
import { STATUS_LABELS, STATUS_ORDER } from "@/lib/task-status";
import { PriorityBadge } from "./priority-badge";

/** 카드 가장자리에 걸친 이전·다음 단계 이동 버튼 — 마우스로 카드에 올렸을 때만. 터치 기기는 카드 아래 이동 줄을 쓴다. */
const MOVE_BUTTON =
  "absolute top-1/2 z-10 -translate-y-1/2 rounded-full border border-zinc-700 bg-zinc-950/90 p-1 text-zinc-400 opacity-0 shadow-lg transition-[opacity,color,transform] duration-150 hover:text-cyan-400 group-hover:opacity-100 motion-icon-press touch:hidden";
/** 터치 기기의 카드 아래 이동 버튼 — 가장자리 화살표는 손가락으로 누르기 작고, 어디로 가는지도 보이지 않았다. */
const TOUCH_MOVE_BUTTON =
  "flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-400 transition-[color,background-color,transform] duration-150 motion-control-press active:bg-zinc-800";

// Keeps a press on an inner button from also triggering the card's whileTap. Must run in
// the capture phase: React's bubble handlers fire only after framer's native card listener.
const stopButtonPress = (event: PointerEvent) => {
  if ((event.target as Element).closest("button")) event.stopPropagation();
};

/** "2026-10-11" → "10/11". 오늘이면 "오늘", 완료 전인데 지났으면 빨갛게 표시한다. */
function describeDue(dueDate: string, isDone: boolean) {
  const today = todayString();
  if (!isDone && dueDate < today) return { label: daysLate(dueDate, today) + "일 지연", isLate: true };
  if (dueDate === today) return { label: "오늘", isLate: !isDone };
  const [, month, day] = dueDate.split("-");
  return { label: `${Number(month)}/${Number(day)}`, isLate: false };
}

interface TaskCardProps {
  task: Task;
  /** 카드에 태그로 보여줄 업무 영역 이름. 없으면 태그를 숨긴다. */
  domainLabel?: string;
  isFirstColumn: boolean;
  isLastColumn: boolean;
  onEdit: (task: Task) => void;
  onRequestMove: (task: Task, direction: "prev" | "next") => void;
  /** 끌어서 다른 칸(상태)으로 옮기기. 보드가 dataTransfer에 작업 id를 담는다. */
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

// forwardRef: AnimatePresence popLayout's PopChild attaches a ref to measure exiting cards.
export const TaskCard = forwardRef<HTMLDivElement, TaskCardProps>(function TaskCard(
  { task, domainLabel, isFirstColumn, isLastColumn, onEdit, onRequestMove, onDragStart, onDragEnd },
  ref
) {
  const initials = task.assignee.name.slice(0, 1);
  const figmaAttachment = task.attachments?.find((item) => item.kind === "figma");
  const spineAttachment = task.attachments?.find((item) => item.kind === "spine");
  const hasLinkedAssets = Boolean(figmaAttachment || spineAttachment);
  const attachmentCount = task.attachments?.length ?? 0;
  const due = task.dueDate ? describeDue(task.dueDate, task.status === "Done") : null;
  const [isDragging, setIsDragging] = useState(false);
  const statusIndex = STATUS_ORDER.indexOf(task.status);
  const touchMoves = [
    { direction: "prev", status: STATUS_ORDER[statusIndex - 1] },
    { direction: "next", status: STATUS_ORDER[statusIndex + 1] },
  ] as const;

  return (
    <motion.div
      ref={ref}
      layout
      layoutId={task.id}
      initial={{ opacity: 0.25, y: 9 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={LIST_MOTION}
      whileTap={{ scale: 0.98 }}
      // whileTap auto-adds tabIndex=0; keep cards out of the tab order as before.
      tabIndex={-1}
      onPointerDownCapture={stopButtonPress}
      onClick={() => onEdit(task)}
      className="group relative cursor-pointer select-none outline-none"
    >
      {/* 네이티브 끌어 놓기는 안쪽 div가 맡는다 — motion.div의 onDragStart는 framer 제스처용이라 겹치지 않게.
          draggable이라 빠르게 끌어도 글자 선택이 아니라 카드 이동으로 처리된다. */}
      <div
        draggable
        onDragStart={(event) => {
          onDragStart(event);
          setIsDragging(true);
        }}
        onDragEnd={() => {
          setIsDragging(false);
          onDragEnd();
        }}
        className={`relative p-3.5 transition-opacity duration-150 ${isDragging ? "opacity-40" : ""}`}
      >
      {/* 카드 배경 — 이동 버튼이 카드 가장자리에 걸치도록 내용과 분리된 층으로 둔다. */}
      <div
        className="absolute inset-0 rounded-xl border border-zinc-800/80 bg-zinc-900 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-colors group-hover:border-zinc-700"
      />

      {!isFirstColumn && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onRequestMove(task, "prev");
          }}
          title="이전 단계로 이동"
          className={`${MOVE_BUTTON} left-0 -translate-x-1/2`}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      )}

      {!isLastColumn && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onRequestMove(task, "next");
          }}
          title="다음 단계로 이동"
          className={`${MOVE_BUTTON} right-0 translate-x-1/2`}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}

      <div className="relative">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium leading-snug text-zinc-100">{task.title}</p>
        {!!task.qaChecks?.length && <span className="shrink-0 text-[11px] text-cyan-400">QA {task.qaChecks.filter(item => item.done).length}/{task.qaChecks.length}</span>}
        <PriorityBadge priority={task.priority} showLabel={false} />
      </div>

      {domainLabel && (
        <span className={`mt-2.5 inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium ${getAvatarColor(domainLabel)}`}>
          {domainLabel}
        </span>
      )}

      <div className="mt-3 flex items-center gap-3 text-[11px] text-zinc-500">
        {due && (
          <span className={`flex items-center gap-1 ${due.isLate ? "font-medium text-red-400" : ""}`}>
            <Clock className="h-3 w-3" />
            {due.label}
          </span>
        )}
        {attachmentCount > 0 && (
          <span className="flex items-center gap-1">
            <Paperclip className="h-3 w-3" />
            {attachmentCount}
          </span>
        )}

        {hasLinkedAssets && (
          <div className="flex items-center gap-1.5">
            {figmaAttachment && (
              <button
                type="button"
                      onClick={(event) => {
                  event.stopPropagation();
                  if (figmaAttachment.url) {
                    window.open(
                      figmaAttachment.url.startsWith("http")
                        ? figmaAttachment.url
                        : `https://${figmaAttachment.url}`,
                      "_blank"
                    );
                  } else {
                    onEdit(task);
                  }
                }}
                title={figmaAttachment.url ? `Figma 시안 열기: ${figmaAttachment.name}` : "Figma 시안 연동"}
                className="rounded-md bg-zinc-800/80 p-1 text-zinc-400 transition-[color,background-color,transform] duration-150 hover:bg-purple-500/20 hover:text-purple-400 motion-icon-press"
              >
                <Figma className="h-3.5 w-3.5" />
              </button>
            )}
            {spineAttachment && (
              <button
                type="button"
                      onClick={(event) => {
                  event.stopPropagation();
                  if (spineAttachment.url) {
                    window.open(
                      spineAttachment.url.startsWith("http")
                        ? spineAttachment.url
                        : `https://${spineAttachment.url}`,
                      "_blank"
                    );
                  } else {
                    onEdit(task);
                  }
                }}
                title={spineAttachment.url ? `Spine 2D 에셋 열기: ${spineAttachment.name}` : "Spine 2D 에셋 연동"}
                className="rounded-md bg-zinc-800/80 p-1 text-zinc-400 transition-[color,background-color,transform] duration-150 hover:bg-emerald-500/20 hover:text-emerald-400 motion-icon-press"
              >
                <Bone className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        <span
          title={`${task.assignee.name} · ${task.assignee.role}`}
          className={`ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(
            task.assignee.name
          )}`}
        >
          {initials}
        </span>
      </div>

      {/* 다음 단계가 오른쪽 끝(앞으로 가는 쪽)이라 이전 단계가 없어도 오른쪽에 붙는다. */}
      <div className="-mx-1.5 -mb-2 mt-2.5 flex items-center border-t border-zinc-800/80 pt-1 mouse:hidden">
        {touchMoves.map(
          ({ direction, status }) =>
            status && (
              <button
                key={direction}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onRequestMove(task, direction);
                }}
                className={`${TOUCH_MOVE_BUTTON} ${direction === "next" ? "ml-auto text-zinc-200" : ""}`}
              >
                {direction === "prev" && <ChevronLeft className="h-3.5 w-3.5" />}
                {STATUS_LABELS[status]}
                {direction === "next" && <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            )
        )}
      </div>
      </div>
      </div>
    </motion.div>
  );
});
