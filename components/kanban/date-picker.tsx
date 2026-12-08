"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { MONTH_MOTION, OVERLAY_EXIT, revealFrom } from "@/lib/motion";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const POPOVER_WIDTH = 340;
const GAP = 12;
/** 달력이 창 위·아래 가장자리에 붙지 않게 남기는 여백. */
const VIEWPORT_MARGIN = 8;

interface DatePickerProps {
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** 값이 비어 있을 때 달력을 열 기준 날짜("YYYY-MM-DD") — 예: 종료일 달력은 시작일 월로 연다. */
  defaultMonth?: string;
}

/** "2026-12-10" · "2026.12.10" · "2026/12/10" · "20261210" → "2026-12-10". 실제로 없는 날짜면 null. */
function parseTypedDate(text: string): string | null {
  const trimmed = text.trim();
  const match = /^(\d{4})\D?(\d{1,2})\D?(\d{1,2})\D?$/.exec(trimmed);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return toDateString(date);
}

function parseDateString(value?: string): Date | undefined {
  if (!value) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  return new Date(year, month - 1, day);
}

function toDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

function getCalendarCells(year: number, month: number) {
  const firstOfMonth = new Date(year, month, 1);
  const startWeekday = firstOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const cells: { date: Date; inCurrentMonth: boolean }[] = [];

  for (let i = startWeekday - 1; i >= 0; i--) {
    cells.push({ date: new Date(year, month - 1, daysInPrevMonth - i), inCurrentMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ date: new Date(year, month, day), inCurrentMonth: true });
  }
  while (cells.length < 42) {
    const last = cells[cells.length - 1].date;
    cells.push({
      date: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1),
      inCurrentMonth: false,
    });
  }

  return cells;
}

export function DatePicker({ value, onChange, placeholder = "날짜 선택", defaultMonth }: DatePickerProps) {
  const selectedDate = parseDateString(value);
  const [isOpen, setIsOpen] = useState(false);
  const [direction, setDirection] = useState(1);
  const [viewDate, setViewDate] = useState(() => selectedDate ?? new Date());
  /** "days" = 날짜 달력, "months" = 연·월 고르기(먼 날짜로 바로 건너뛸 때). */
  const [view, setView] = useState<"days" | "months">("days");
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; origin: "left" | "right" } | null>(
    null
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      const clickedTrigger = triggerRef.current?.contains(target);
      const clickedPopover = popoverRef.current?.contains(target);
      if (!clickedTrigger && !clickedPopover) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault(); // 달력만 닫고, 달력을 품은 서랍·모달은 남긴다(useEscapeKey가 확인한다).
        setIsOpen(false);
      }
    }

    function handleReposition() {
      setIsOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [isOpen]);

  function openPicker() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(POPOVER_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
      const overflowsRight = rect.right + GAP + width > window.innerWidth;
      // 옆 어느 쪽에도 자리가 없는 좁은 화면(휴대폰)이면 트리거 아래에 화면 안으로 맞춰 연다.
      const below = overflowsRight && rect.left - GAP - width < 0;
      setCoords(
        below
          ? {
              top: rect.bottom + GAP,
              left: Math.min(Math.max(VIEWPORT_MARGIN, rect.left), window.innerWidth - VIEWPORT_MARGIN - width),
              origin: "left",
            }
          : { top: rect.top, left: overflowsRight ? rect.left - GAP - width : rect.right + GAP, origin: overflowsRight ? "right" : "left" }
      );
    }
    setViewDate(selectedDate ?? parseDateString(defaultMonth) ?? new Date());
    setView("days");
    setTyped(value ?? "");
    setTypedError(false);
    setIsOpen(true);
  }

  // 트리거 옆에 열린 달력이 창 아래로 넘치면 위로 올린다(모달 하단의 날짜 칸에서 잘리지 않게).
  // offsetHeight는 열릴 때의 scale 애니메이션과 무관한 실제 높이다.
  useLayoutEffect(() => {
    if (!isOpen || !coords) return;
    const height = popoverRef.current?.offsetHeight ?? 0;
    const maxTop = window.innerHeight - height - VIEWPORT_MARGIN;
    if (coords.top > maxTop) setCoords({ ...coords, top: Math.max(VIEWPORT_MARGIN, maxTop) });
  }, [isOpen, coords, view]);

  function applyTyped() {
    if (!typed.trim()) return;
    const parsed = parseTypedDate(typed);
    if (!parsed) {
      setTypedError(true);
      return;
    }
    onChange(parsed);
    setIsOpen(false);
  }

  function handleTypedKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault(); // 달력을 품은 폼이 제출되지 않게.
    applyTyped();
  }

  function handleSelectDay(date: Date) {
    onChange(toDateString(date));
    setIsOpen(false);
  }

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const cells = getCalendarCells(year, month);
  /** 화살표 한 번에 넘기는 달 수 — 날짜 달력은 한 달, 연·월 고르기는 한 해. */
  const monthStep = view === "days" ? 1 : 12;
  const today = new Date();

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (isOpen ? setIsOpen(false) : openPicker())}
        className="flex w-full items-center rounded-lg border border-zinc-700 bg-zinc-950 py-3 pl-4 pr-11 text-left text-base text-zinc-100 transition-colors hover:border-zinc-600 focus:border-cyan-500 focus:outline-none"
      >
        <span className={selectedDate ? "text-zinc-100" : "text-zinc-600"}>
          {selectedDate
            ? `${selectedDate.getFullYear()}년 ${selectedDate.getMonth() + 1}월 ${selectedDate.getDate()}일`
            : placeholder}
        </span>
      </button>

      <CalendarDays className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-cyan-400" />

      {selectedDate && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onChange("");
          }}
          title="날짜 지우기"
          className="absolute right-11 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 transition-colors hover:text-zinc-300"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {isOpen && coords && (
              <motion.div
                ref={popoverRef}
                {...revealFrom("top")}
                style={{
                  position: "fixed",
                  top: coords.top,
                  left: coords.left,
                  transformOrigin: coords.origin === "left" ? "left top" : "right top",
                }}
                className="z-[80] w-[340px] max-w-[calc(100vw-1rem)] rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl"
              >
                <input
                  value={typed}
                  onChange={(event) => {
                    setTyped(event.target.value);
                    setTypedError(false);
                  }}
                  onKeyDown={handleTypedKeyDown}
                  placeholder="직접 입력 · 2026-12-10"
                  aria-label="날짜 직접 입력"
                  aria-invalid={typedError}
                  className={`mb-3 w-full rounded-md border bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none ${
                    typedError ? "border-red-500/60" : "border-zinc-700 focus:border-cyan-500"
                  }`}
                />
                {typedError && <p className="-mt-2 mb-2 text-xs text-red-400">YYYY-MM-DD 형식의 실제 날짜를 입력하세요.</p>}

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    aria-label={view === "days" ? "이전 달" : "이전 해"}
                    onClick={() => { setDirection(-1); setViewDate(new Date(year, month - monthStep, 1)); }}
                    className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 motion-icon-press"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setView(view === "days" ? "months" : "days")}
                    title={view === "days" ? "연·월 고르기" : "날짜 고르기"}
                    className="rounded-md px-2 py-1 text-sm font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
                  >
                    {view === "days" ? `${year}년 ${month + 1}월` : `${year}년`}
                  </button>
                  <button
                    type="button"
                    aria-label={view === "days" ? "다음 달" : "다음 해"}
                    onClick={() => { setDirection(1); setViewDate(new Date(year, month + monthStep, 1)); }}
                    className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 motion-icon-press"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                {/* 날짜 ↔ 연·월 격자 전환은 투명도만 바꾼다 — 칸이 갑자기 바뀌는 느낌만 덜고 움직임은 두지 않는다. */}
                <AnimatePresence mode="popLayout" initial={false}>
                {view === "months" ? (
                  <motion.div
                    key={`months-${year}`}
                    initial={{ opacity: 0.2, x: direction * 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, transition: OVERLAY_EXIT }}
                    transition={MONTH_MOTION}
                    className="mt-3 grid grid-cols-3 gap-1.5"
                  >
                    {Array.from({ length: 12 }, (_, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => {
                          setViewDate(new Date(year, index, 1));
                          setView("days");
                        }}
                        className={`rounded-md py-2.5 text-sm font-medium transition-colors motion-control-press ${
                          index === month ? "bg-cyan-500/15 text-cyan-300" : "text-zinc-200 hover:bg-zinc-800"
                        }`}
                      >
                        {index + 1}월
                      </button>
                    ))}
                  </motion.div>
                ) : (
                <motion.div
                  key={`days-${year}-${month}`}
                  initial={{ opacity: 0.2, x: direction * 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, transition: OVERLAY_EXIT }}
                  transition={MONTH_MOTION}
                >
                <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-medium text-zinc-500">
                  {WEEKDAYS.map((weekday) => (
                    <span key={weekday} className="py-1">
                      {weekday}
                    </span>
                  ))}
                </div>

                <div className="mt-1 grid grid-cols-7 gap-1">
                  {cells.map(({ date, inCurrentMonth }) => {
                    const isSelected = selectedDate ? isSameDay(date, selectedDate) : false;
                    const isToday = isSameDay(date, today);

                    return (
                      <button
                        key={date.toISOString()}
                        type="button"
                        onClick={() => handleSelectDay(date)}
                        className={`flex aspect-square w-full items-center justify-center rounded-full text-base font-medium transition-colors motion-icon-press ${
                          isSelected
                            ? "bg-cyan-500 text-zinc-950"
                            : inCurrentMonth
                              ? "text-zinc-200 hover:bg-zinc-800"
                              : "text-zinc-700 hover:bg-zinc-800/50"
                        } ${isToday && !isSelected ? "ring-1 ring-inset ring-cyan-500/50" : ""}`}
                      >
                        {date.getDate()}
                      </button>
                    );
                  })}
                </div>
                </motion.div>
                )}
                </AnimatePresence>

                <button
                  type="button"
                  onClick={() => handleSelectDay(today)}
                  className="mt-3 w-full rounded-md border border-zinc-700 py-2 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800 motion-control-press"
                >
                  오늘
                </button>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
