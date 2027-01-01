"use client";

/**
 * Stack panel — Kokonut UI(https://kokonutui.com, MIT, @dorianbaffier)의 "Stack panel"을 이 프로젝트에 맞게 옮겼다.
 * framer-motion·토큰 색을 쓰고, 움직임 값(STACK_SPRING·STACK_PARALLAX)은 원본 그대로다.
 * 줄을 누르면 다음 화면이 오른쪽에서 밀려 들어오고, 누른 줄의 글자가 위 제목으로 날아간다.
 * 뒤로 버튼·Esc·오른쪽으로 밀기로 돌아온다.
 */

import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import {
  AnimatePresence,
  animate,
  motion,
  type PanInfo,
  useAnimate,
  useMotionValue,
  useTransform,
} from "framer-motion";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { EASE_OUT, motionActive, STACK_PARALLAX, STACK_SPRING } from "@/lib/motion";

export interface StackRow {
  id: string;
  label: string;
  /** 오른쪽 회색 글자 — 설정의 지금 값 등. */
  detail?: string;
  /** 이 줄이 여는 화면 id. */
  to?: string;
  /** 오른쪽에 둘 그 밖의 것(배지 등). */
  trailing?: ReactNode;
  icon?: ReactNode;
  onSelect?: () => void;
  /** 한 섹션에서 하나를 고르는 줄 — 체크 표시. */
  selected?: boolean;
  /** 켜고 끄는 줄 — 스위치 표시. */
  checked?: boolean;
  tone?: "default" | "danger";
}

export interface StackSection {
  title?: string;
  rows: StackRow[];
  /** 섹션 아래 작은 안내. */
  footer?: string;
}

export interface StackPage {
  title: string;
  sections: StackSection[];
}

interface StackPanelProps {
  pages: Record<string, StackPage>;
  /** 처음 보이는 화면. */
  root: string;
  className?: string;
}

// 손을 놓았을 때 너비의 이만큼 넘게 밀었거나 이보다 빨리 튕기면 뒤로 간다.
const POP_DISTANCE = 80;
const POP_VELOCITY = 450;

interface Origin {
  /** 누른 줄 글자의 위치(패널 기준). */
  left: number;
  top: number;
  height: number;
  fontSize: number;
}

/** 위 제목 — 줄에서 들어오면 그 줄 글자에서 제목 자리로 날아오고, 아니면 조금 미끄러지며 나타난다. */
function Title({
  text,
  origin,
  direction,
  panel,
}: {
  text: string;
  origin: Origin | null;
  direction: 1 | -1;
  panel: HTMLElement | null;
}) {
  const [scope, run] = useAnimate<HTMLSpanElement>();

  useLayoutEffect(() => {
    const el = scope.current;
    if (!(el && panel) || !motionActive()) return;
    if (!origin) {
      run(el, { opacity: [0, 1], x: [direction * 24, 0] }, { duration: 0.28, ease: EASE_OUT });
      return;
    }
    const box = panel.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    const fontSize = Number.parseFloat(getComputedStyle(el).fontSize);
    const scale = origin.fontSize / fontSize;
    const dx = origin.left - (own.left - box.left);
    const dy = origin.top + origin.height / 2 - (own.top - box.top + own.height / 2);
    // 첫 프레임 전에 줄 자리에 둬서, 제목 자리에 먼저 번쩍 보이지 않게 한다.
    el.style.transform = `translateX(${dx}px) translateY(${dy}px) scale(${scale})`;
    run(el, { x: [dx, 0], y: [dy, 0], scale: [scale, 1], opacity: [1, 1] }, STACK_SPRING.push);
  }, [scope, run, origin, direction, panel]);

  return (
    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <motion.span
        ref={scope}
        className="w-fit max-w-[55%] truncate text-sm font-semibold text-zinc-100"
        exit={{ opacity: 0, x: direction * -40, transition: { duration: 0.18, ease: EASE_OUT } }}
        style={{ transformOrigin: "left center" }}
      >
        {text}
      </motion.span>
    </span>
  );
}

function Page({
  page,
  onOpen,
  measureRef,
}: {
  page: StackPage;
  onOpen: (row: StackRow, label: HTMLElement) => void;
  measureRef?: (el: HTMLDivElement | null) => void;
}) {
  return (
    <div ref={measureRef} className="flex flex-col gap-4 px-3 pb-3 pt-2">
      {page.sections.map((section, index) => (
        <section key={index}>
          {section.title && <h3 className="mb-1.5 px-3 text-[11px] font-medium text-zinc-500">{section.title}</h3>}
          <ul className="divide-y divide-zinc-800/70 overflow-hidden rounded-xl bg-zinc-800/40">
            {section.rows.map((row) => (
              <li key={row.id}>
                <RowView row={row} onOpen={onOpen} />
              </li>
            ))}
          </ul>
          {section.footer && <p className="mt-1.5 px-3 text-[11px] leading-5 text-zinc-500">{section.footer}</p>}
        </section>
      ))}
    </div>
  );
}

function RowView({ row, onOpen }: { row: StackRow; onOpen: (row: StackRow, label: HTMLElement) => void }) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const interactive = Boolean(row.to || row.onSelect);
  const content = (
    <>
      {row.icon && <span className="flex shrink-0 text-zinc-500">{row.icon}</span>}
      <span
        ref={labelRef}
        className={`min-w-0 flex-1 truncate text-left text-sm ${row.tone === "danger" ? "text-red-400" : "text-zinc-100"}`}
      >
        {row.label}
      </span>
      {row.detail && <span className="max-w-[45%] shrink-0 truncate text-xs text-zinc-500">{row.detail}</span>}
      {row.trailing}
      {row.checked !== undefined && <Toggle on={row.checked} />}
      {row.selected !== undefined && (
        <Check aria-hidden="true" className={`h-4 w-4 shrink-0 text-cyan-400 ${row.selected ? "" : "invisible"}`} />
      )}
      {row.to && <ChevronRight aria-hidden="true" className="-mr-1 h-4 w-4 shrink-0 text-zinc-500" />}
    </>
  );
  const base = "flex min-h-10 w-full items-center gap-2.5 px-3 py-2";
  if (!interactive) return <div className={base}>{content}</div>;

  const className = `${base} outline-none transition-colors duration-150 hover:bg-zinc-800/70 focus-visible:bg-zinc-800/70 active:bg-zinc-800`;
  const onClick = () => {
    if (labelRef.current) onOpen(row, labelRef.current);
  };
  if (row.checked !== undefined) {
    return (
      <button type="button" role="switch" aria-checked={row.checked} data-row={row.id} onClick={onClick} className={className}>
        {content}
      </button>
    );
  }
  return (
    <button type="button" aria-pressed={row.selected} data-row={row.id} onClick={onClick} className={className}>
      {content}
    </button>
  );
}

export function StackPanel({ pages, root, className = "" }: StackPanelProps) {
  const [stack, setStack] = useState<string[]>([root]);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  // 첫 화면을 재기 전에는 "auto" — 서버 렌더에도 높이가 있다.
  const [height, setHeight] = useState<number | "auto">("auto");
  const [busy, setBusy] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const observer = useRef<ResizeObserver | null>(null);
  // 화면마다 그 화면을 연 줄 — 뒤로 가면 그 줄로 포커스를 돌려준다.
  const openers = useRef<string[]>([]);
  // 위 화면의 위치. 아래 화면은 이 값에서 계산해, 밀기·뒤로·끌기 모두 두 화면이 함께 움직인다.
  const x = useMotionValue(0);
  const [width, setWidth] = useState(320);
  const underX = useTransform(x, (v) => -STACK_PARALLAX * (width - v));
  const shade = useTransform(x, [0, width], [0.12, 0]);

  const top = stack.at(-1) ?? root;
  const under = stack.length > 1 ? stack.at(-2) : undefined;
  const parent = under ? pages[under] : undefined;

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const watch = new ResizeObserver(() => setWidth(body.clientWidth));
    watch.observe(body);
    return () => {
      watch.disconnect();
      observer.current?.disconnect();
    };
  }, []);

  // 패널 높이는 맨 위 화면을 따라간다.
  const measure = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!el) return;
    observer.current = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.current.observe(el);
  }, []);

  const push = (row: StackRow, label: HTMLElement) => {
    row.onSelect?.();
    if (!(row.to && pages[row.to]) || busy) return;
    const box = panelRef.current?.getBoundingClientRect();
    const rect = label.getBoundingClientRect();
    setOrigin(
      box
        ? {
            left: rect.left - box.left,
            top: rect.top - box.top,
            height: rect.height,
            fontSize: Number.parseFloat(getComputedStyle(label).fontSize),
          }
        : null
    );
    setDirection(1);
    setBusy(true);
    x.set(width);
    const to = row.to;
    openers.current.push(row.id);
    flushSync(() => setStack((s) => [...s, to]));
    if (motionActive()) animate(x, 0, STACK_SPRING.push).then(() => setBusy(false));
    else { x.set(0); setBusy(false); }
    backRef.current?.focus({ preventScroll: true });
  };

  const pop = () => {
    if (stack.length < 2 || busy) return;
    setOrigin(null);
    setDirection(-1);
    setBusy(true);
    const opener = openers.current.pop();
    const hadFocus = panelRef.current?.contains(document.activeElement);
    const finishPop = () => {
      // 한 프레임 안에서 둘 다 — 옛 위 화면이 빠지면서 위치가 원래대로 돌아온다.
      flushSync(() => setStack((s) => s.slice(0, -1)));
      x.set(0);
      setBusy(false);
      if (hadFocus && opener) {
        const rows = bodyRef.current?.querySelectorAll<HTMLElement>(`[data-row="${CSS.escape(opener)}"]`);
        [...(rows ?? [])].find((el) => !el.closest("[aria-hidden='true']"))?.focus({ preventScroll: true });
      }
    };
    if (motionActive()) animate(x, width, STACK_SPRING.pop).then(finishPop);
    else finishPop();
  };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (x.get() > POP_DISTANCE || info.velocity.x > POP_VELOCITY) pop();
    else if (motionActive()) animate(x, 0, STACK_SPRING.push);
    else x.set(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // 첫 화면이 아니면 Esc는 뒤로 가기 — preventDefault로 처리했음을 알려 바깥 팝업은 닫히지 않는다.
    if (event.key === "Escape" && stack.length > 1) {
      event.preventDefault();
      pop();
    }
  };

  return (
    <div ref={panelRef} onKeyDown={onKeyDown} className={`relative w-full overflow-hidden ${className}`}>
      <div className="relative z-10 flex h-11 items-center border-b border-zinc-800/70 px-2">
        <AnimatePresence initial={false}>
          {parent && (
            <motion.button
              key="back"
              ref={backRef}
              type="button"
              onClick={pop}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="relative z-10 flex max-w-[30%] items-center rounded-lg py-1.5 pl-1 pr-2 text-xs text-zinc-400 outline-none transition-colors duration-150 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-600"
            >
              <ChevronLeft aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="truncate">{parent.title}</span>
            </motion.button>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          <Title
            key={`${top}-${stack.length}`}
            text={pages[top]?.title ?? ""}
            origin={origin}
            direction={direction}
            panel={panelRef.current}
          />
        </AnimatePresence>
      </div>

      <motion.div ref={bodyRef} animate={{ height }} transition={STACK_SPRING.height} className="relative">
        {under && pages[under] && (
          <motion.div
            key={`${under}-${stack.length - 1}`}
            aria-hidden="true" inert
            className="pointer-events-none absolute inset-x-0 top-0"
            style={{ x: underX }}
          >
            <Page page={pages[under]} onOpen={() => undefined} />
            <motion.div className="absolute inset-0 bg-zinc-950" style={{ opacity: shade }} />
          </motion.div>
        )}
        {pages[top] && (
          <motion.div
            key={`${top}-${stack.length}`}
            className="relative bg-surface-popover"
            drag={stack.length > 1 && !busy ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragDirectionLock
            dragElastic={{ left: 0, right: 1 }}
            dragMomentum={false}
            onDragEnd={onDragEnd}
            style={{ x, boxShadow: stack.length > 1 ? "-8px 0 24px -12px rgb(0 0 0 / 0.3)" : "" }}
          >
            <Page page={pages[top]} onOpen={push} measureRef={measure} />
          </motion.div>
        )}
      </motion.div>
    </div>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative h-[22px] w-9 shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-cyan-500" : "bg-[#717680]"}`}
    >
      <span
        // 강조색이 모노톤이라 켜진 트랙이 다크에선 흰색이다 — 손잡이를 바탕색으로 뒤집는다(Switch와 같다).
        className={`absolute left-0.5 top-0.5 h-[18px] w-[18px] rounded-full shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          on ? "translate-x-3.5 bg-zinc-950" : "bg-white"
        }`}
      />
    </span>
  );
}
