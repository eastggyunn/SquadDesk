"use client";

import { isImeComposing } from "@/lib/ime";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { getAvatarColor } from "@/lib/avatar-color";
import { revealFrom, dropdownRow } from "@/lib/motion";
import { HoverHighlight } from "@/components/ui/hover-highlight";
import { FLOATING_LIST_CLASSNAME, floatingOptionClassName } from "@/components/ui/floating-list";
import { buildMentionPattern, type MentionMember, type PickedMention } from "./mention-popover";

const MAX_RESULTS = 6;
const PICKER_WIDTH = 240;
const PICKER_GAP = 6;
/** 위쪽으로 열지 정할 때 쓰는 목록 높이 어림값. */
const ESTIMATED_PICKER_HEIGHT = 260;

/** 커서 바로 앞이 "@검색어"이면(앞은 줄 처음이거나 공백) 그 시작 자리와 검색어를 돌려준다. */
function findTrigger(value: string, caret: number) {
  const match = /(^|\s)@([^\s@]*)$/.exec(value.slice(0, caret));
  return match ? { start: caret - match[2].length - 1, query: match[2] } : null;
}

export interface MentionTextareaHandle {
  /** 커서 자리에 글자를 넣고 커서를 그 뒤로 옮긴다(이모지·@ 버튼). */
  insert: (text: string) => void;
  /** @ 버튼 — 커서 자리에서 멘션 목록을 연다(앞 글자와 붙어 있으면 한 칸 띄운다). */
  startMention: () => void;
}

interface MentionTextareaProps {
  value: string;
  onChange: (value: string, picked?: PickedMention) => void;
  /** 멘션 목록이 열려 있는 동안의 ↑↓·Enter·Tab·Esc는 목록이 먼저 쓰고, 나머지만 넘긴다. */
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  members: MentionMember[];
  isLoading?: boolean;
  placeholder?: string;
  "aria-label"?: string;
  rows?: number;
}

/**
 * 멘션 입력칸 — DesignBookmark "Mention picker"(Pro)를 영상으로 보고 옮겼다.
 * 글자를 투명하게 한 진짜 <textarea>(입력·IME·선택·붙여넣기 그대로) 아래에 같은 글꼴의 거울 층을 깔아
 * "@이름"을 칩으로 그린다. 칩은 배경·테두리 그림자만 더해 글자 폭이 바뀌지 않는다.
 * "@"를 치면 커서 바로 밑(공간이 없으면 위)에 멤버 목록이 열려 치는 대로 걸러지고, 고르면 칩이 톡 튄다.
 */
export const MentionTextarea = forwardRef<MentionTextareaHandle, MentionTextareaProps>(function MentionTextarea(
  { value, onChange, onKeyDown, members, isLoading, placeholder, "aria-label": ariaLabel, rows = 2 },
  ref
) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const listId = useId();

  const [trigger, setTrigger] = useState<{ start: number; query: string } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<{ left: number; top?: number; bottom?: number; openUp: boolean } | null>(
    null
  );
  const [popAt, setPopAt] = useState<number | null>(null);
  /** Esc로 닫은 "@" 자리 — 같은 자리에서 계속 쳐도 다시 열지 않는다. */
  const dismissedAt = useRef<number | null>(null);

  const results = useMemo(() => {
    if (!trigger) return [];
    const query = trigger.query.toLowerCase();
    return members.filter((member) => member.name.toLowerCase().includes(query)).slice(0, MAX_RESULTS);
  }, [members, trigger]);
  const isOpen = trigger !== null;

  /** 커서 위치를 다시 읽어 "@검색어"가 있는지 본다(입력·커서 이동·포커스마다). */
  const refreshTrigger = useCallback(() => {
    const el = textareaRef.current;
    const found =
      el && document.activeElement === el && el.selectionStart === el.selectionEnd
        ? findTrigger(el.value, el.selectionStart)
        : null;
    if (found?.start !== dismissedAt.current) dismissedAt.current = null;
    const next = dismissedAt.current === null ? found : null;
    // 커서만 움직이고 결과가 같으면 다시 그리지 않는다.
    setTrigger((prev) => (prev?.start === next?.start && prev?.query === next?.query ? prev : next));
  }, []);

  useEffect(refreshTrigger, [value, refreshTrigger]);
  useEffect(() => {
    document.addEventListener("selectionchange", refreshTrigger);
    return () => document.removeEventListener("selectionchange", refreshTrigger);
  }, [refreshTrigger]);

  // 검색어가 바뀌면 첫 줄부터 고른다.
  useEffect(() => setActiveIndex(0), [trigger?.query]);

  // 목록 자리는 거울 층의 "@" 표시 위치를 기준으로 잡는다.
  useLayoutEffect(() => {
    if (!trigger) {
      setPosition(null);
      return;
    }
    const rect = markerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const openUp = window.innerHeight - rect.bottom < ESTIMATED_PICKER_HEIGHT && rect.top > window.innerHeight / 2;
    const left = Math.min(rect.left - 8, window.innerWidth - PICKER_WIDTH - 8);
    const next = openUp
      ? { left, bottom: window.innerHeight - rect.top + PICKER_GAP, openUp }
      : { left, top: rect.bottom + PICKER_GAP, openUp };
    setPosition((prev) =>
      prev && prev.left === next.left && prev.top === next.top && prev.bottom === next.bottom ? prev : next
    );
    // 검색어를 치는 동안 "@" 자리는 그대로라 "@"의 위치가 바뀔 때만 다시 잰다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger?.start]);

  function replaceRange(start: number, end: number, text: string, picked?: PickedMention) {
    const el = textareaRef.current;
    const next = value.slice(0, start) + text + value.slice(end);
    onChange(next, picked);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  }

  useImperativeHandle(ref, () => ({
    insert(text) {
      const el = textareaRef.current;
      replaceRange(el?.selectionStart ?? value.length, el?.selectionEnd ?? value.length, text);
    },
    startMention() {
      const el = textareaRef.current;
      const start = el?.selectionStart ?? value.length;
      const needsSpace = start > 0 && !/\s/.test(value[start - 1]);
      dismissedAt.current = null;
      replaceRange(start, el?.selectionEnd ?? value.length, needsSpace ? " @" : "@");
    },
  }));

  function choose(member: MentionMember) {
    if (!trigger) return;
    const caret = trigger.start + 1 + trigger.query.length;
    setPopAt(trigger.start);
    setTrigger(null);
    replaceRange(trigger.start, caret, "@" + member.name + " ", { ...member, start: trigger.start });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const isComposing = isImeComposing(event);
    if (trigger && !isComposing) {
      if (event.key === "Escape") {
        // 목록만 닫고, 입력칸을 품은 서랍은 남긴다(useEscapeKey가 defaultPrevented를 본다).
        event.preventDefault();
        dismissedAt.current = trigger.start;
        setTrigger(null);
        return;
      }
      if (results.length > 0) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          setActiveIndex((index) => (index + step + results.length) % results.length);
          return;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          choose(results[activeIndex] ?? results[0]);
          return;
        }
      }
    }
    onKeyDown?.(event);
  }

  // 거울 층: 멤버 이름과 맞는 "@이름"은 칩으로, 목록이 열린 "@" 앞에는 자리 표시를 둔다.
  const pattern = useMemo(() => buildMentionPattern(members.map((member) => member.name)), [members]);
  const mirror = useMemo(() => {
    const nodes: ReactNode[] = [];
    const markerAt = trigger?.start ?? -1;
    let cursor = 0;

    const pushText = (end: number) => {
      if (markerAt >= cursor && markerAt < end) {
        nodes.push(value.slice(cursor, markerAt), <span key="marker" ref={markerRef} />);
        nodes.push(value.slice(markerAt, end));
      } else nodes.push(value.slice(cursor, end));
      cursor = end;
    };

    for (const match of pattern ? Array.from(value.matchAll(pattern)) : []) {
      const start = match.index ?? 0;
      pushText(start);
      if (start === markerAt) nodes.push(<span key="marker" ref={markerRef} />);
      nodes.push(
        <span
          key={`chip-${start}`}
          className={`inline-block rounded-[4px] bg-cyan-500/15 text-cyan-300 shadow-[0_0_0_2px_rgb(var(--accent-500)/0.15)] ${
            start === popAt ? "motion-favorite-pop" : ""
          }`}
          onAnimationEnd={() => setPopAt(null)}
        >
          {match[0]}
        </span>
      );
      cursor = start + match[0].length;
    }
    pushText(value.length);
    // 끝이 줄바꿈이면 거울 층도 한 줄을 더 가져야 스크롤 높이가 맞는다.
    nodes.push("​");
    return nodes;
  }, [pattern, value, trigger?.start, popAt]);

  const fieldClassName =
    "w-full whitespace-pre-wrap break-words break-keep px-4 pb-1 pt-3 text-base leading-6 md:text-sm md:leading-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

  return (
    <div className="relative">
      <div
        ref={mirrorRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden text-zinc-100 ${fieldClassName}`}
      >
        {mirror}
      </div>
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        onFocus={refreshTrigger}
        onBlur={() => setTrigger(null)}
        onScroll={(event) => {
          if (mirrorRef.current) mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
        }}
        rows={rows}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen && results.length ? `${listId}-${activeIndex}` : undefined}
        className={`relative block max-h-40 resize-none bg-transparent text-transparent caret-zinc-100 placeholder:text-zinc-600 focus:outline-none ${fieldClassName}`}
      />

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {isOpen && position && (
              <motion.div
                key="mention-picker"
                {...revealFrom(position.openUp ? "bottom" : "top")}
                // 목록을 눌러도 입력칸 포커스(커서)를 뺏지 않는다.
                onPointerDown={(event) => event.preventDefault()}
                style={{
                  position: "fixed",
                  left: position.left,
                  top: position.top,
                  bottom: position.bottom,
                  width: PICKER_WIDTH,
                  transformOrigin: position.openUp ? "16px 100%" : "16px 0%",
                }}
                className={FLOATING_LIST_CLASSNAME}
              >
                <p className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-zinc-500">멤버 멘션</p>
                {isLoading ? (
                  <p className="px-2 py-3 text-center text-xs text-zinc-500">멤버 목록을 불러오는 중입니다...</p>
                ) : results.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-zinc-500">
                    {trigger?.query ? `"${trigger.query}"와 맞는 멤버가 없어요` : "멘션할 멤버가 없습니다."}
                  </p>
                ) : (
                  <ul id={listId} role="listbox">
                    {results.map((member, index) => (
                      <motion.li
                        key={member.id}
                        id={`${listId}-${index}`}
                        role="option"
                        aria-selected={index === activeIndex}
                        {...dropdownRow(index)}
                        onPointerEnter={() => setActiveIndex(index)}
                        onClick={() => choose(member)}
                        className={`${floatingOptionClassName(index === activeIndex, false, true)} !justify-start`}
                      >
                        {index === activeIndex && <HoverHighlight />}
                        <span
                          className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(
                            member.name
                          )}`}
                        >
                          {member.name.slice(0, 1)}
                        </span>
                        <span className="relative truncate">{member.name}{members.some(m => m.name === member.name && m.id !== member.id) && " · " + member.id.slice(-6)}</span>
                      </motion.li>
                    ))}
                  </ul>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
});
