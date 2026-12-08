"use client";

import type { ReactNode } from "react";

const PADDING = "px-3.5 py-[9px]";
const TEXT = "whitespace-pre-wrap break-words text-sm leading-[22px]";

interface ChatBubbleProps {
  text: string;
  /** 말풍선 아래쪽에 붙는 첨부 등. */
  footer?: ReactNode;
  isOwn: boolean;
  /** 화면을 연 뒤 새로 온 메시지만 움직인다(처음 불러온 기록은 그대로 놓인다). */
  isFresh: boolean;
  /** 같은 사람의 앞·뒤 말풍선과 붙는 쪽 모서리를 덜 둥글게 해 한 묶음으로 보이게 한다. */
  joinsPrev: boolean;
  joinsNext: boolean;
}

function cornerClassName(isOwn: boolean, joinsPrev: boolean, joinsNext: boolean) {
  if (isOwn) return `${joinsPrev ? "rounded-tr-md" : ""} ${joinsNext ? "rounded-br-md" : ""}`;
  return `${joinsPrev ? "rounded-tl-md" : ""} ${joinsNext ? "rounded-bl-md" : ""}`;
}

export function ChatBubble({ text, footer, isOwn, isFresh, joinsPrev, joinsNext }: ChatBubbleProps) {
  const shell = `rounded-[20px] ${cornerClassName(isOwn, joinsPrev, joinsNext)} ${
    isOwn ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 text-zinc-100"
  }`;

  return (
    <div className={`${shell} ${PADDING} ${isFresh ? "motion-tab-panel" : ""}`}>
      {text && <p className={TEXT}>{text}</p>}
      {footer}
    </div>
  );
}
