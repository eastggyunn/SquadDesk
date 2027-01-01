"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { CalendarClock, X } from "lucide-react";
import type { AppNotification } from "@/lib/types";
import { getAvatarColor } from "@/lib/avatar-color";
import { formatRelativeTime } from "@/lib/format";
import { describeNotification } from "@/lib/notifications";
import { motionActive } from "@/lib/motion";

/** 접혔을 때 뒤 카드가 비치는 높이와 장수, 펼쳤을 때 카드 사이 간격(px). */
const PEEK = 10;
const VISIBLE_BEHIND = 2;
const GAP = 8;
/** 재기 전에 쓰는 카드 높이. */
const FALLBACK_HEIGHT = 72;
/** 이만큼 밀거나(px) 이보다 빠르게 튕기면(px/ms) 지운다. */
const DISMISS_DISTANCE = 100;
const DISMISS_VELOCITY = 0.45;
/** 가로 밀기인지 세로 스크롤인지 정하기 전까지 기다리는 움직임(px). */
const AXIS_LOCK = 6;
/** 놓았을 때 제자리로 돌아오는 스프링 — 임계 감쇠라 넘치지 않고, 놓은 속도만큼 조금 더 갔다 돌아온다. */
const SPRING_STIFFNESS = 520;
const SPRING_DAMPING = 34;
const SPRING_MASS = 0.6;
/** 던져진 카드는 놓은 속도(최소 1400px/s)로 날아가며 점점 빨라진다. */
const FLIGHT_MIN_SPEED = 1400;
const FLIGHT_ACCEL = 4200;
/** 놓는 속도는 마지막 80ms 움직임으로 잰다. */
const VELOCITY_WINDOW_MS = 80;
/** 카드 배치(펼침·접힘·빈자리 메우기) 전환. */
const LAYOUT_TRANSITION = "transform calc(240ms * var(--motion)) var(--ease-float), opacity calc(240ms * var(--motion)) var(--ease-float)";
const HEIGHT_TRANSITION = "height calc(240ms * var(--motion)) var(--ease-float)";

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  /** 잡았을 때 이미 있던 위치(돌아오는 중에 다시 잡은 경우). */
  originX: number;
  dx: number;
  axis: "x" | "y" | null;
  samples: { t: number; x: number }[];
}

const opacityFor = (x: number) => Math.max(1 - Math.abs(x) / 240, 0.3);

function releaseVelocity(samples: { t: number; x: number }[]) {
  const last = samples.at(-1);
  if (!last) return 0;
  let first = last;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (last.t - samples[i].t > VELOCITY_WINDOW_MS) break;
    first = samples[i];
  }
  const dt = last.t - first.t;
  return dt > 0 ? (last.x - first.x) / dt : 0;
}

/** 놓았을 때 날아갈 방향, 0이면 제자리로. 가운데로 되돌리는 튕김은 지우기로 치지 않는다. */
function dismissDirection(dx: number, velocity: number): 1 | -1 | 0 {
  const flick = Math.abs(velocity) > DISMISS_VELOCITY && Math.sign(velocity) === Math.sign(dx);
  if (Math.abs(dx) < DISMISS_DISTANCE && !flick) return 0;
  return (dx === 0 ? velocity : dx) > 0 ? 1 : -1;
}

interface NotificationStackProps {
  /** 최신순. 새로 도착하면 맨 앞에 들어온다. */
  notifications: AppNotification[];
  onOpen: (notification: AppNotification) => void;
  /** 밀어 던진 카드가 화면 밖으로 나간 뒤 불린다. */
  onRemove: (id: string) => void;
}

export function NotificationStack({ notifications, onOpen, onRemove }: NotificationStackProps) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set());

  const listRef = useRef<HTMLOListElement>(null);
  const swipeRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const lastY = useRef(new Map<string, number>());
  const swipeX = useRef(new Map<string, number>());
  const frames = useRef(new Map<string, number>());
  const dismissed = useRef(new Set<string>());
  const stopListening = useRef<(() => void) | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  // 카드 높이는 처음 붙을 때와 실제로 크기가 바뀔 때(글이 다시 줄바꿈될 때)만 잰다.
  // 관찰자는 effect에서 만들고 이미 있는 카드를 등록한다. 그 뒤에 들어오는 카드는 ref에서 등록한다.
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      setHeights((prev) => {
        let next = prev;
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.id;
          const height = Math.round(entry.borderBoxSize[0]?.blockSize ?? 0);
          if (id && height && prev[id] !== height) {
            next = next === prev ? { ...prev } : next;
            next[id] = height;
          }
        }
        return next;
      });
    });
    observerRef.current = observer;
    for (const card of Array.from(listRef.current?.children ?? [])) observer.observe(card);
    const running = frames.current;
    return () => {
      observer.disconnect();
      observerRef.current = null;
      for (const frame of running.values()) cancelAnimationFrame(frame);
      stopListening.current?.();
    };
  }, []);

  const observeCard = useCallback((node: HTMLLIElement | null) => {
    if (node) observerRef.current?.observe(node);
  }, []);

  const laidOut = notifications.filter((item) => !leaving.has(item.id));
  const isExpanded = (isHovered || isFocused || isPinned) && laidOut.length > 1;
  const heightOf = (id: string) => heights[id] ?? FALLBACK_HEIGHT;
  const frontHeight = laidOut[0] ? heightOf(laidOut[0].id) : 0;
  const stackHeight = isExpanded
    ? laidOut.reduce((sum, item) => sum + heightOf(item.id), 0) + Math.max(laidOut.length - 1, 0) * GAP
    : frontHeight + Math.min(laidOut.length - 1, VISIBLE_BEHIND) * PEEK;

  const offsets: number[] = [];
  let running = 0;
  for (const item of laidOut) {
    offsets.push(running);
    running += heightOf(item.id) + GAP;
  }

  function stopFrame(id: string) {
    const frame = frames.current.get(id);
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      frames.current.delete(id);
    }
  }

  function paint(id: string, x: number) {
    swipeX.current.set(id, x);
    const node = swipeRefs.current.get(id);
    if (!node) return;
    node.style.transform = x === 0 ? "" : `translateX(${x}px)`;
    node.style.opacity = x === 0 ? "" : `${opacityFor(x)}`;
  }

  /** 카드 하나의 시뮬레이션을 다 끝났다고 할 때까지 매 프레임 진행한다. */
  function run(id: string, step: (dt: number) => boolean, onDone?: () => void) {
    stopFrame(id);
    let last = performance.now();
    const tick = (now: number) => {
      // 프레임이 밀리거나 탭이 뒤로 가도 카드가 튀지 않게 한 걸음을 제한한다.
      const dt = Math.min((now - last) / 1000, 0.028);
      last = now;
      if (step(dt)) {
        frames.current.delete(id);
        onDone?.();
        return;
      }
      frames.current.set(id, requestAnimationFrame(tick));
    };
    frames.current.set(id, requestAnimationFrame(tick));
  }

  function snapBack(id: string, velocity: number) {
    if (!motionActive()) {
      paint(id, 0);
      return;
    }
    let x = swipeX.current.get(id) ?? 0;
    let v = velocity * 1000;
    run(id, (dt) => {
      if (!motionActive()) { paint(id, 0); return true; }
      v += ((-SPRING_STIFFNESS * x - SPRING_DAMPING * v) / SPRING_MASS) * dt;
      x += v * dt;
      if (Math.abs(x) < 0.5 && Math.abs(v) < 10) {
        paint(id, 0);
        return true;
      }
      paint(id, x);
      return false;
    });
  }

  function finishDismiss(id: string) {
    lastY.current.delete(id);
    swipeX.current.delete(id);
    dismissed.current.delete(id);
    setLeaving((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    onRemove(id);
  }

  /** 카드를 옆으로 던진다. 밀기는 놓은 속도를 이어 가고, 버튼·키보드는 최소 속도로 출발한다. */
  function dismiss(id: string, direction: 1 | -1, velocity = 0) {
    if (dismissed.current.has(id)) return;
    dismissed.current.add(id);
    setLeaving((prev) => new Set(prev).add(id));
    const node = swipeRefs.current.get(id);

    // 키보드·버튼으로 지우면 포커스가 페이지로 떨어지지 않고 다음(없으면 이전) 카드로 간다.
    if (node?.contains(document.activeElement)) {
      const at = laidOut.findIndex((item) => item.id === id);
      const next = laidOut[at + 1] ?? laidOut[at - 1];
      const target = next ? swipeRefs.current.get(next.id)?.querySelector("article") : listRef.current;
      target?.focus();
    }

    if (!node || !motionActive()) {
      finishDismiss(id);
      return;
    }
    const end = direction * node.offsetWidth * 1.1;
    const distance = swipeX.current.get(id) ?? 0;
    const speed = Math.max(Math.abs(velocity) * 1000, FLIGHT_MIN_SPEED);
    const duration = distance
      ? ((Math.sqrt(speed ** 2 + 2 * FLIGHT_ACCEL * Math.abs(end - distance)) - speed) / FLIGHT_ACCEL) * 1000
      : 200;
    const flight = node.animate([
      { transform: `translateX(${distance}px)`, opacity: opacityFor(distance) },
      { transform: `translateX(${end}px)`, opacity: 0 },
    ], { duration, easing: distance ? "ease-in" : "cubic-bezier(.23, 1, .32, 1)", fill: "forwards" });
    void flight.finished.then(() => finishDismiss(id), () => finishDismiss(id));
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>, depth: number, id: string) {
    // 접혀 있을 때는 맨 앞 카드만 밀 수 있고, 진행 중인 밀기를 다른 손가락이 가로채지 않는다.
    if (drag.current || leaving.has(id) || (!isExpanded && depth > 0)) return;
    suppressClick.current = false;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    stopFrame(id);
    const { pointerId } = event;
    // 카드 밖에서 손을 뗀 경우(세로로 끌다 벗어남)에도 다음 밀기를 막지 않게 정리한다.
    const release = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      stopListening.current?.();
      if (drag.current?.pointerId === pointerId) {
        drag.current = null;
        if (swipeX.current.get(id)) snapBack(id, 0);
      }
    };
    stopListening.current?.();
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    stopListening.current = () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      stopListening.current = null;
    };
    drag.current = {
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: swipeX.current.get(id) ?? 0,
      dx: 0,
      axis: null,
      samples: [{ t: event.timeStamp, x: event.clientX }],
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>, id: string) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (current.axis === null) {
      if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
      current.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (current.axis === "x") event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (current.axis !== "x") return;
    current.dx = current.originX + dx;
    current.samples.push({ t: event.timeStamp, x: event.clientX });
    if (current.samples.length > 20) current.samples.shift();
    paint(id, current.dx); // 손가락을 따라가는 직접 조작은 모션 설정과 무관하게 표시한다.
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>, id: string) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.type !== "pointerup" || current.axis !== "x") {
      if (swipeX.current.get(id)) snapBack(id, 0);
      return;
    }
    suppressClick.current = true;
    const velocity = releaseVelocity(current.samples);
    const direction = dismissDirection(current.dx, velocity);
    if (direction === 0) {
      snapBack(id, velocity);
      return;
    }
    // 더미 쪽으로 향하던 속도는 날아가는 데 싣지 않는다.
    dismiss(id, direction, Math.sign(velocity) === direction ? velocity : 0);
  }

  function handleCardKeyDown(event: KeyboardEvent<HTMLElement>, notification: AppNotification) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      onOpen(notification);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      // 누른 채로 두면 포커스가 옮겨 간 다음 카드까지 지워진다.
      if (!event.repeat) dismiss(notification.id, 1);
    }
  }

  return (
    // 마우스·포커스는 더미를 펼치기만 한다. 모든 동작에는 따로 버튼·키가 있다.
    <div
      onFocus={() => setIsFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setIsFocused(false);
      }}
      onPointerEnter={(event) => event.pointerType === "mouse" && setIsHovered(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && setIsHovered(false)}
    >
      <ol
        ref={listRef}
        aria-label="알림"
        tabIndex={-1}
        className="relative outline-none"
        style={{ height: stackHeight, transition: HEIGHT_TRANSITION }}
      >
        {notifications.map((notification) => {
          const index = laidOut.findIndex((item) => item.id === notification.id);
          const isLeaving = index === -1;
          const depth = Math.max(index, 0);
          const isHiddenBehind = !(isExpanded || depth <= VISIBLE_BEHIND);
          const scale = isExpanded || isLeaving ? 1 : 1 - Math.min(depth, VISIBLE_BEHIND) * 0.05;
          // 뒤 카드는 아래쪽을 맞춰, 높이가 달라도 맨 앞 카드 밑으로 한 줄씩 비치게 한다.
          const restingY = isExpanded ? offsets[depth] : frontHeight + Math.min(depth, VISIBLE_BEHIND) * PEEK - heightOf(notification.id) * scale;
          const y = isLeaving ? (lastY.current.get(notification.id) ?? 0) : restingY;
          if (!isLeaving) lastY.current.set(notification.id, restingY);
          const isMuted = !isExpanded && depth > 0;

          return (
            <li
              key={notification.id}
              ref={observeCard}
              data-id={notification.id}
              className="absolute inset-x-0 top-0 origin-top"
              style={{
                transform: `translateY(${y}px) scale(${scale})`,
                opacity: isHiddenBehind ? 0 : 1,
                zIndex: notifications.length - depth,
                pointerEvents: isHiddenBehind ? "none" : undefined,
                transition: LAYOUT_TRANSITION,
              }}
            >
              <div
                ref={(node) => {
                  if (node) swipeRefs.current.set(notification.id, node);
                  else swipeRefs.current.delete(notification.id);
                }}
                className="touch-pan-y"
                onPointerDown={(event) => handlePointerDown(event, depth, notification.id)}
                onPointerMove={(event) => handlePointerMove(event, notification.id)}
                onPointerUp={(event) => handlePointerUp(event, notification.id)}
                onPointerCancel={(event) => handlePointerUp(event, notification.id)}
                onLostPointerCapture={(event) => {
                  if (event.target === event.currentTarget) handlePointerUp(event, notification.id);
                }}
              >
                <article
                  aria-label={`${describeNotification(notification)}${notification.excerpt ? `. ${notification.excerpt}` : ""}`}
                  tabIndex={isHiddenBehind ? -1 : 0}
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    // 접힌 더미의 앞 카드를 누르면 먼저 펼치고, 펼친 뒤에 누르면 해당 화면으로 간다.
                    if (!isExpanded && laidOut.length > 1) setIsPinned(true);
                    else onOpen(notification);
                  }}
                  onKeyDown={(event) => handleCardKeyDown(event, notification)}
                  className="group/card relative flex cursor-pointer select-none gap-2.5 rounded-xl border border-surface-hairline bg-surface-raised p-3 shadow-raised outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
                >
                  <NotificationCardContent notification={notification} isMuted={isMuted} />
                  <button
                    type="button"
                    aria-label="알림 삭제"
                    tabIndex={isHiddenBehind ? -1 : 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      dismiss(notification.id, 1);
                    }}
                    className={`absolute -left-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-surface-hairline bg-surface-popover text-zinc-500 opacity-0 transition-opacity duration-150 hover:text-zinc-100 focus-visible:opacity-100 group-hover/card:opacity-100 touch:opacity-100 ${
                      isMuted ? "hidden" : ""
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </article>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 카드 안쪽 — 뒤에 깔린 카드는 가장자리만 보이므로 내용을 흐려 비치지 않게 한다. */
function NotificationCardContent({ notification, isMuted }: { notification: AppNotification; isMuted: boolean }) {
  return (
    <div className={`flex min-w-0 flex-1 gap-2.5 transition-opacity duration-200 ${isMuted ? "opacity-0" : ""}`}>
      {notification.actorName ? (
        <span
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(
            notification.actorName
          )}`}
        >
          {notification.actorName.slice(0, 1)}
        </span>
      ) : (
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
          <CalendarClock className="h-3.5 w-3.5" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`line-clamp-2 text-sm ${notification.isRead ? "text-zinc-400" : "text-zinc-100"}`}>
            {describeNotification(notification)}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
            {formatRelativeTime(notification.createdAt)}
          </span>
        </span>
        {notification.excerpt && <span className="mt-0.5 block truncate text-xs text-zinc-500">{notification.excerpt}</span>}
      </span>
      {!notification.isRead && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-cyan-400" aria-label="안 읽음" />}
    </div>
  );
}
