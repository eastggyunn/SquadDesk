"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { CHAT_SPRING, CHAT_WORD_MAX, CHAT_WORD_STAGGER } from "@/lib/motion";

const PADDING = "px-3.5 py-[9px]";
const TEXT = "whitespace-pre-wrap break-words text-sm leading-[22px]";

/** 받은 말풍선이 열리기 시작하는 알약 크기(px). */
const PILL = { width: 56, height: 40 };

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

/**
 * 1:1 대화 말풍선 — DesignBookmark "Streaming reply"를 사람 사이 대화용으로 옮겼다.
 * 내가 보낸 말풍선은 아래에서 톡 올라오고, 받은 말풍선은 작은 알약에서 내용 크기로 열리며
 * 낱말이 하나씩 떠올라 또렷해진다. 다 열리면 평범한 글자로 바꿔 움직이는 요소를 남기지 않는다.
 */
export function ChatBubble({ text, footer, isOwn, isFresh, joinsPrev, joinsNext }: ChatBubbleProps) {
  const shell = `rounded-[20px] ${cornerClassName(isOwn, joinsPrev, joinsNext)} ${
    isOwn ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 text-zinc-100"
  }`;

  if (!isFresh) return <StaticBubble className={shell} text={text} footer={footer} />;

  if (isOwn) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.92 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={CHAT_SPRING.enter}
        style={{ transformOrigin: "100% 100%" }}
        className={`${shell} ${PADDING}`}
      >
        {text && <p className={TEXT}>{text}</p>}
        {footer}
      </motion.div>
    );
  }

  return <ArrivingBubble shellClassName={shell} text={text} footer={footer} />;
}

/** 받은 말풍선 — 알약에서 열리는 크기와 낱말별 등장. 끝나면 정적인 말풍선으로 바뀐다. */
function ArrivingBubble({ shellClassName, text, footer }: { shellClassName: string; text: string; footer?: ReactNode }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{ width: number; height: number } | null>(null);
  const [isSettled, setIsSettled] = useState(false);

  // 낱말과 그 사이 공백(줄바꿈 포함)을 그대로 나눠 둔다 — 공백은 글자 그대로 둬 줄바꿈이 유지된다.
  const tokens = text ? text.split(/(\s+)/).filter(Boolean) : [];
  const isWord = (token: string) => !/^\s+$/.test(token);
  const wordCount = tokens.filter(isWord).length;
  const stagger = Math.min(CHAT_WORD_STAGGER, CHAT_WORD_MAX / Math.max(wordCount, 1));

  // 그리기 전에 내용이 차지할 크기를 잰다 — 안쪽은 바깥 너비와 상관없이(w-max) 메시지 열(data-bubble-column)
  // 너비까지만 늘어난다. 말풍선을 감싼 요소는 말풍선 크기를 따라가므로 기준이 될 수 없다.
  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    const column = outer?.closest<HTMLElement>("[data-bubble-column]");
    if (!outer || !inner || !column) return;
    inner.style.maxWidth = `${column.clientWidth}px`;
    setTarget({ width: inner.offsetWidth, height: inner.offsetHeight });
  }, []);

  if (isSettled) return <StaticBubble className={shellClassName} text={text} footer={footer} />;

  let wordIndex = 0;
  return (
    <motion.div
      ref={outerRef}
      initial={{ opacity: 0, y: 14, ...PILL }}
      animate={{ opacity: 1, y: 0, ...(target ?? PILL) }}
      transition={{ ...CHAT_SPRING.enter, width: CHAT_SPRING.size, height: CHAT_SPRING.size }}
      // 글자 없이 첨부만 온 메시지는 낱말 애니메이션이 없으니 크기가 다 열리면 끝낸다.
      onAnimationComplete={wordCount === 0 && target ? () => setIsSettled(true) : undefined}
      className={`${shellClassName} overflow-hidden`}
    >
      <div ref={innerRef} className={`w-max ${PADDING}`}>
        {text && (
          <p className={TEXT}>
            {tokens.map((token, index) => {
              if (!isWord(token)) return token;
              const order = wordIndex++;
              const isLast = order === wordCount - 1;
              return (
                <motion.span
                  key={index}
                  className="inline-block"
                  initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
                  animate={target ? { opacity: 1, y: 0, filter: "blur(0px)" } : undefined}
                  transition={{ ...CHAT_SPRING.word, delay: order * stagger }}
                  onAnimationComplete={isLast ? () => setIsSettled(true) : undefined}
                >
                  {token}
                </motion.span>
              );
            })}
          </p>
        )}
        {footer}
      </div>
    </motion.div>
  );
}

function StaticBubble({ className, text, footer }: { className: string; text: string; footer?: ReactNode }) {
  return (
    <div className={`${className} ${PADDING}`}>
      {text && <p className={TEXT}>{text}</p>}
      {footer}
    </div>
  );
}
