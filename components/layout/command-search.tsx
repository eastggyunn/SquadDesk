"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useMotionValue, useSpring } from "framer-motion";
import { Bug as BugIcon, Hash, Search, SquareCheckBig, User } from "lucide-react";
import { COMMAND_SPRING, motionActive } from "@/lib/motion";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { listTasks } from "@/lib/supabase/repositories/tasks";
import { listBugs } from "@/lib/supabase/repositories/bugs";
import { listChannels } from "@/lib/supabase/repositories/chat";
import { listProjectMembers } from "@/lib/supabase/repositories/project-members";
import type { Bug, Task } from "@/lib/types";
import type { ChatChannel } from "@/lib/store/chat-store";
import { bugHref, channelHref, taskHref } from "@/lib/notifications";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useBugsStore } from "@/lib/store/bugs-store";
import { useChatStore } from "@/lib/store/chat-store";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { NAV_ITEMS } from "./nav-items";

const OPEN_WIDTH = 360;

const MAX_PER_GROUP = 5;
const SHORTCUT_KEY = "k";

const SWAP_PROPS = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: COMMAND_SPRING.swap,
};

const noSubscribe = () => () => {};
function readIsMac() {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform ?? navigator.platform);
}
const isModDown = (event: KeyboardEvent, mac: boolean) => (mac ? event.metaKey : event.ctrlKey);
// Option을 누르면 event.key가 바뀌는 자판이 있어 물리 키로도 확인한다.
const isShortcutKey = (event: KeyboardEvent) =>
  event.key.toLowerCase() === SHORTCUT_KEY || event.code === `Key${SHORTCUT_KEY.toUpperCase()}`;

function Key({ label, isOn = false }: { label: string; isOn?: boolean }) {
  return (
    <kbd
      data-on={isOn || undefined}
      className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-surface-hairline px-1.5 font-sans text-[11px] font-medium leading-none text-zinc-500 transition-colors duration-150 data-[on]:bg-zinc-700 data-[on]:text-zinc-50 data-[on]:duration-75"
    >
      {label}
    </kbd>
  );
}

export function CommandSearch() {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // 서버와 첫 렌더에선 null(마크업 일치), 그다음 실제 값.
  const mac = useSyncExternalStore(noSubscribe, readIsMac, () => null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [held, setHeld] = useState({ mod: false, key: false });

  // 눌림은 React 상태가 아니라 모션 값이 맡는다 — 누를 때마다 다시 그리지 않고 스프링만 따라간다.
  const pressTarget = useMotionValue(1);
  const scale = useSpring(pressTarget, COMMAND_SPRING.press);
  const press = (isDown: boolean) => pressTarget.set(isDown && motionActive() ? 0.965 : 1);
  useLayoutEffect(() => {
    if (isOpen) inputRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  function close() {
    setIsOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  // 어디서든 ⌘K로 연다. 키를 누르는 동안 버튼의 키 모양에 불이 들어오고 버튼이 살짝 눌린다.
  useEffect(() => {
    // 열려 있는 동안은 입력창이 키를 받는다.
    if (mac === null || isOpen) return;
    const sync = (event: KeyboardEvent, isDown: boolean) => {
      const next = { mod: isModDown(event, mac), key: isDown && isShortcutKey(event) };
      setHeld((current) => (current.mod === next.mod && current.key === next.key ? current : next));
      press(next.mod || next.key);
    };
    const isRelevant = (event: KeyboardEvent) => event.key === "Meta" || event.key === "Control" || isShortcutKey(event);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isRelevant(event)) return;
      sync(event, true);
      if (!event.repeat && isModDown(event, mac) && isShortcutKey(event)) {
        event.preventDefault();
        setIsOpen(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => isRelevant(event) && sync(event, false);
    const release = () => {
      setHeld({ mod: false, key: false });
      press(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- press는 모션 값만 바꾼다.
  }, [mac, isOpen]);

  // 바깥을 누르면 접힌다.
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  const modLabel = mac === false ? "Ctrl" : "⌘";

  return (
    // 휴대폰에서는 상단 바 맨 오른쪽에 둔다 — 결과 목록이 이 오른쪽 끝에서 왼쪽으로 펼쳐져 화면 안에 들어온다.
    <div ref={rootRef} className="relative max-md:order-last">
      <motion.div
        layout
        transition={{ layout: COMMAND_SPRING.open }}
        style={{ scale, borderRadius: 18, width: isOpen ? OPEN_WIDTH : "auto" }}
        onPointerDown={() => !isOpen && press(true)}
        onPointerUp={() => press(false)}
        onPointerLeave={() => press(false)}
        onPointerCancel={() => press(false)}
        // 휴대폰에서는 상단 바에 남은 만큼만 펼친다(화면 이름 일부·알림 버튼 자리 140px를 비켜 둔다).
        className={`relative flex h-9 max-w-[calc(100vw-140px)] items-center overflow-hidden bg-surface-hover text-sm text-zinc-400 transition-colors duration-150 ${
          isOpen ? "" : "hover:bg-surface-hairline"
        }`}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {isOpen ? (
            <motion.div
              key="field"
              className="flex w-full items-center gap-2.5 pl-3 pr-2"
              {...SWAP_PROPS}
            >
              <Search className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onBlur={(event) => {
                  // 결과 목록을 누르는 중이면 접지 않는다.
                  if (!query && !rootRef.current?.contains(event.relatedTarget as Node)) close();
                }}
                placeholder="작업, 버그, 채널, 멤버 검색"
                aria-label="작업, 버그, 채널, 멤버 검색"
                role="combobox"
                aria-expanded={isOpen}
                aria-controls="command-search-results"
                className="min-w-0 flex-1 bg-transparent text-zinc-100 outline-none placeholder:text-zinc-500"
              />
              <span className="flex max-md:hidden">
                <Key label="Esc" />
              </span>
            </motion.div>
          ) : (
            <motion.button
              key="button"
              type="button"
              aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
              aria-expanded={false}
              onClick={() => setIsOpen(true)}
              className="flex h-9 cursor-pointer select-none items-center gap-2.5 whitespace-nowrap pl-3 pr-2 outline-none max-md:px-2.5"
              {...SWAP_PROPS}
            >
              <Search className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
              {/* 휴대폰은 아이콘만 — 단축키도 없다. */}
              <span className="max-md:sr-only">검색</span>
              <span
                aria-hidden="true"
                className={`flex items-center gap-1 transition-opacity duration-200 max-md:hidden ${mac === null ? "opacity-0" : ""}`}
              >
                <Key label={modLabel} isOn={held.mod} />
                <Key label="K" isOn={held.key} />
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>

      {isOpen && <SearchResults query={query} onClose={close} />}
    </div>
  );
}

interface SearchResult {
  id: string;
  group: string;
  label: string;
  hint?: string;
  href: string;
  icon: ReactNode;
}

const iconClass = "h-4 w-4 shrink-0 text-zinc-500";

interface SearchData {
  tasks: Task[];
  bugs: Bug[];
  channels: ChatChannel[];
  members: { name: string; role: string }[];
}

const EMPTY_DATA: SearchData = { tasks: [], bugs: [], channels: [], members: [] };
/** 실데이터는 열 때 한 번만 읽고 잠깐 재사용한다 — 검색 때문에 실시간 구독을 열지 않는다. */
const CACHE_MS = 60_000;
let cache: { projectId: string; at: number; data: SearchData } | null = null;

/** 검색할 데이터 — 데모는 브라우저 저장소, 실데이터는 지금 프로젝트에서 한 번 불러온다(열렸을 때만). */
function useSearchSources(): SearchData {
  const supabaseMode = isSupabaseConfigured();
  const { activeProject } = useActiveProject();
  const projectId = supabaseMode ? (activeProject?.id ?? null) : null;

  const mockTasks = useTasksStore((state) => state.tasks);
  const mockBugs = useBugsStore((state) => state.bugs);
  const mockChannels = useChatStore((state) => state.channels);
  const mockData = useMemo<SearchData>(
    () => ({
      tasks: mockTasks,
      bugs: mockBugs,
      channels: mockChannels,
      // 데모에는 멤버 테이블이 없어 작업 담당자를 멤버로 본다(상단 바 아바타와 같다).
      members: Array.from(new Map(mockTasks.map((task) => [task.assignee.name, task.assignee])).values()),
    }),
    [mockTasks, mockBugs, mockChannels]
  );

  const [remoteData, setRemoteData] = useState<SearchData>(() =>
    cache && cache.projectId === projectId ? cache.data : EMPTY_DATA
  );
  useEffect(() => {
    if (!projectId) return;
    if (cache && cache.projectId === projectId && Date.now() - cache.at < CACHE_MS) {
      setRemoteData(cache.data);
      return;
    }
    let isCurrent = true;
    const supabase = getBrowserSupabaseClient();
    Promise.all([
      listTasks(supabase, projectId),
      listBugs(supabase, projectId),
      listChannels(supabase, projectId),
      listProjectMembers(supabase, projectId),
    ])
      .then(([tasks, bugs, channels, members]) => {
        const data = { tasks, bugs, channels, members };
        cache = { projectId, at: Date.now(), data };
        if (isCurrent) setRemoteData(data);
      })
      .catch(() => {
        // 못 불러오면 화면 바로가기만 남는다 — 검색창이 깨지지는 않는다.
      });
    return () => {
      isCurrent = false;
    };
  }, [projectId]);

  return supabaseMode ? remoteData : mockData;
}

function SearchResults({ query, onClose }: { query: string; onClose: () => void }) {
  const router = useRouter();
  const { tasks, bugs, channels, members } = useSearchSources();
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const positions = useRef(new Map<string, number>());

  // 쌓인 창 순서를 따른다 — 서랍 위에서 열었으면 검색만 닫힌다.
  useEscapeKey(onClose);

  const results = useMemo((): SearchResult[] => {
    const needle = query.trim().toLowerCase();
    const matches = (text: string) => text.toLowerCase().includes(needle);
    const take = <T,>(items: T[], toResult: (item: T) => SearchResult, text: (item: T) => string) =>
      items.filter((item) => matches(text(item))).slice(0, MAX_PER_GROUP).map(toResult);

    // 아무것도 안 쳤으면 화면 바로가기만 보여 준다.
    const pages: SearchResult[] = NAV_ITEMS.filter((item) => matches(item.label)).map(({ href, label, icon: Icon }) => ({
      id: `page-${href}`,
      group: "화면",
      label,
      href,
      icon: <Icon className={iconClass} />,
    }));
    if (!needle) return pages;

    return [
      ...take(tasks, (task) => ({ id: `task-${task.id}`, group: "작업", label: task.title, hint: task.assignee.name, href: taskHref(task.id), icon: <SquareCheckBig className={iconClass} /> }), (task) => task.title),
      ...take(bugs, (bug) => ({ id: `bug-${bug.id}`, group: "버그", label: bug.title, hint: bug.status, href: bugHref(bug.id), icon: <BugIcon className={iconClass} /> }), (bug) => bug.title),
      ...take(channels, (channel) => ({ id: `channel-${channel.id}`, group: "채널", label: channel.name, href: channelHref(channel.id), icon: <Hash className={iconClass} /> }), (channel) => channel.name),
      ...take(members, (member) => ({ id: `member-${member.name}`, group: "멤버", label: member.name, hint: member.role, href: "/members", icon: <User className={iconClass} /> }), (member) => member.name),
      ...pages,
    ];
  }, [query, tasks, bugs, channels, members]);

  useLayoutEffect(() => {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-result-key]") ?? []);
    const next = new Map<string, number>();
    const animations: Animation[] = [];
    rows.forEach((row, index) => {
      const key = row.dataset.resultKey!;
      const to = row.offsetTop;
      const from = positions.current.get(key);
      next.set(key, to);
      if (!motionActive() || from === to) return;
      animations.push(row.animate([
        { transform: `translateY(${from === undefined ? 9 : from - to}px)`, opacity: from === undefined ? 0.25 : 1 },
        { transform: "none", opacity: 1 },
      ], {
        duration: 215,
        delay: from === undefined ? Math.min(index, 5) * 19 : 0,
        easing: "cubic-bezier(.22, .77, .26, 1)",
        fill: "backwards",
      }));
    });
    positions.current = next;
    return () => animations.forEach((animation) => animation.cancel());
  }, [results]);

  // 검색어가 바뀌면 첫 결과를 고른다.
  useEffect(() => setActiveIndex(0), [query]);

  function choose(result: SearchResult) {
    onClose();
    router.push(result.href);
  }

  // 입력창에 포커스가 있는 채로 ↑↓·Enter를 받는다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return; // 한글 조합 중 Enter는 글자 확정이다.
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex((index) => (results.length ? (index + step + results.length) % results.length : 0));
      } else if (event.key === "Enter" && results[activeIndex]) {
        event.preventDefault();
        choose(results[activeIndex]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- choose는 매 렌더 같은 일을 한다.
  }, [results, activeIndex]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div
      style={{ width: OPEN_WIDTH }}
      className="absolute right-0 max-w-[calc(100vw-2rem)] top-full z-[70] mt-2 rounded-2xl border border-zinc-800 bg-surface-popover p-2 shadow-panel">
      {results.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-zinc-500">&lsquo;{query.trim()}&rsquo;에 맞는 결과가 없습니다.</p>
      ) : (
        <ul ref={listRef} id="command-search-results" role="listbox" aria-label="검색 결과" className="relative max-h-[60vh] overflow-y-auto">
          {results.map((result, index) => (
            <li key={result.id} data-result-key={result.id} role="presentation">
              {(index === 0 || results[index - 1].group !== result.group) && (
                <p className="px-3 pb-1 pt-2 text-xs text-zinc-500 first:pt-1">{result.group}</p>
              )}
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
                onMouseMove={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(result)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm ${
                  index === activeIndex ? "bg-surface-raised text-zinc-50" : "text-zinc-300"
                }`}
              >
                {result.icon}
                <span className="min-w-0 flex-1 truncate">{result.label}</span>
                {result.hint && <span className="shrink-0 text-xs text-zinc-500">{result.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
