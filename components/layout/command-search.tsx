"use client";

import { createPortal } from "react-dom";
import { observePosition, viewportBounds } from "@/lib/floating-position";
import { isImeComposing } from "@/lib/ime";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useIsPresent, useMotionValue, useSpring } from "framer-motion";
import { Bug as BugIcon, Hash, FileText, Package, Search, SquareCheckBig, User } from "lucide-react";
import { COMMAND_SPRING, motionActive } from "@/lib/motion";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { demoBuilds } from "@/lib/build-qa";
import { useDocumentsStore } from "@/lib/store/documents-store";
import { searchKinds, pageSize, mergeSearchPage, type SearchPages, type SearchKind, type SearchRow } from "@/lib/workspace-search";
import { bugHref, channelHref, taskHref } from "@/lib/notifications";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useBugsStore } from "@/lib/store/bugs-store";
import { useChatStore } from "@/lib/store/chat-store";
import { useEscapeKey } from "@/lib/hooks/use-escape-key";
import { searchSurface } from "@/components/ui/button-styles";
import { NAV_ITEMS } from "./nav-items";

const OPEN_WIDTH = 360;


const SHORTCUT_KEY = "k";

const SWAP_PROPS = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, pointerEvents: "none" as const },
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
  const resultsRef = useRef<HTMLDivElement>(null);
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
    if (!isOpen) return;
    pressTarget.jump(1);
    scale.jump(1);
    inputRef.current?.focus({ preventScroll: true });
    const anchor = rootRef.current;
    const results = resultsRef.current;
    if (!anchor || !results) return;
    return observePosition(anchor, results, () => {
      const viewport = viewportBounds();
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(OPEN_WIDTH, viewport.right - viewport.left);
      const top = Math.max(viewport.top, rect.bottom + 8);
      Object.assign(results.style, {
        left: Math.max(viewport.left, Math.min(rect.right - width, viewport.right - width)) + "px",
        width: width + "px", top: top + "px", maxHeight: Math.max(0, viewport.bottom - top) + "px"
      });
    });
  }, [isOpen, pressTarget, scale]);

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
      const next = { mod: isModDown(event, mac), key: isDown && isModDown(event, mac) && isShortcutKey(event) };
      setHeld((current) => (current.mod === next.mod && current.key === next.key ? current : next));
      press(next.key);
    };
    const isRelevant = (event: KeyboardEvent) => event.key === "Meta" || event.key === "Control" || isShortcutKey(event);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isRelevant(event) || isImeComposing(event) || document.querySelector('[data-modal-open], [data-nav-drawer][data-open], [data-popover]')) return;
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
      release();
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
      if (!rootRef.current?.contains(event.target as Node) && !resultsRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  const modLabel = mac === false ? "Ctrl" : "⌘";

  return (
    // 휴대폰에서는 상단 바 맨 오른쪽에 둔다 — 결과 목록이 이 오른쪽 끝에서 왼쪽으로 펼쳐져 화면 안에 들어온다.
    <div ref={rootRef} className="relative max-md:order-last">
      <motion.div
        // 오른쪽 끝을 고정하고 실제 너비만 바꾼다. 글자와 아이콘은 늘리지 않는다.
        style={{ scale, transformOrigin: "right center", width: isOpen ? "min(" + OPEN_WIDTH + "px, 100vw - 140px)" : undefined }}
        onPointerDown={() => !isOpen && press(true)}
        onPointerUp={() => press(false)}
        onPointerLeave={() => press(false)}
        onPointerCancel={() => press(false)}
        // 휴대폰에서는 상단 바에 남은 만큼만 펼친다(화면 이름 일부·알림 버튼 자리 140px를 비켜 둔다).
        className={`${searchSurface} relative w-36 max-md:w-9 ${
          isOpen ? "" : "hover:bg-surface-hairline"
        }`}
      >
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500 max-md:left-2.5" aria-hidden="true" />
        <AnimatePresence initial={false}>
          {isOpen ? (
            <motion.div
              key="field"
              className="absolute inset-0 flex items-center gap-2.5 pl-10 pr-2"
              {...SWAP_PROPS}
            >
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onBlur={(event) => {
                  // 결과 목록을 누르는 중이면 접지 않는다.
                  if (!query && !rootRef.current?.contains(event.relatedTarget as Node)) close();
                }}
                maxLength={150} placeholder="작업, 버그, 문서, 빌드 등 검색"
                aria-label="작업, 버그, 문서, 빌드, 채널, 멤버 검색"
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
              className="absolute inset-0 flex h-9 cursor-pointer select-none items-center justify-between gap-2 whitespace-nowrap pl-10 pr-2.5 outline-none max-md:px-0"
              {...SWAP_PROPS}
            >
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

      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {isOpen && (
            <motion.div ref={resultsRef} {...SWAP_PROPS} data-search-popup
              className="fixed z-[70] flex max-h-[60dvh] flex-col overflow-auto overscroll-contain rounded-2xl border border-zinc-800 bg-surface-popover p-2 shadow-panel">
              <SearchResults query={query} onClose={close} />
            </motion.div>
          )}
        </AnimatePresence>, document.body
      )}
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
  more?: SearchKind;
}

const iconClass = "h-4 w-4 shrink-0 text-zinc-500";

const types = {
  task: ["작업", SquareCheckBig, taskHref],
  bug: ["버그", BugIcon, bugHref],
  document: ["문서", FileText, (id:string) => "/docs?doc=" + id],
  build: ["빌드", Package, (id:string) => "/builds?build=" + id],
  channel: ["채널", Hash, channelHref],
  member: ["멤버", User, () => "/members"],
} as const;

function demoSearch(query: string, offset: number, only?: SearchKind) {
  const {tasks} = useTasksStore.getState();
  const {documents} = useDocumentsStore.getState();
  const members = Array.from(new Map(tasks.map(t => [t.assignee.name, t.assignee])).values());
  const rows: SearchRow[] = [
    ...tasks.map(t => ({kind:"task" as const, id:t.id, label:t.title, hint:t.status + " · " + t.assignee.name})),
    ...useBugsStore.getState().bugs.map(b => ({kind:"bug" as const, id:b.id, label:b.title, hint:b.status + " · " + b.location})),
    ...documents.map(d => ({kind:"document" as const, id:d.id, label:d.title, hint:documents.find(p => p.id === d.parentId)?.title ?? "최상위"})),
    ...demoBuilds.map(b => ({kind:"build" as const, id:b.id, label:b.name, hint:b.version_label + " · " + b.branch})),
    ...useChatStore.getState().channels.map(c => ({kind:"channel" as const, id:c.id, label:c.name, hint:"채팅"})),
    ...members.map(m => ({kind:"member" as const, id:m.name, label:m.name, hint:m.role})),
  ];
  return (only ? [only] : searchKinds).flatMap(kind => rows.filter(row => row.kind === kind &&
    (row.label + (kind === "build" ? " " + row.hint : "")).toLowerCase().includes(query)).slice(offset, offset + pageSize + 1));
}

type SearchProps = { query:string; onClose:() => void };
function SearchResults({query, onClose}: SearchProps) {
  const {activeProject} = useActiveProject();
  const {id} = useCurrentUser();
  const needle = query.trim().toLowerCase();
  // 검색어 또는 세션·프로젝트가 바뀐 렌더에서 이전 결과를 즉시 제거한다.
  return <Results key={JSON.stringify([id, activeProject?.id, needle])} project={id ? activeProject?.id : undefined}
    query={needle} onClose={onClose} />;
}

function Results({query, onClose, project}: SearchProps & {project?:string}) {
  const router = useRouter();
  const [pages, setPages] = useState<SearchPages>({});
  const [request, setRequest] = useState<{kind?:SearchKind; offset:number}>({offset:0});
  const [loading, setLoading] = useState(!!query);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const positions = useRef(new Map<string, number>());
  const present = useIsPresent();
  useEscapeKey(onClose);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const {signal} = controller;
    const {kind, offset} = request;
    setLoading(true);
    setFailed(false);
    const timer = setTimeout(async () => {
      try {
        let rows: SearchRow[] = [];
        if (!isSupabaseConfigured()) rows = demoSearch(query, offset, kind);
        else if (project) {
          const {data, error} = await getBrowserSupabaseClient().rpc("search_workspace", {
            p_project:project, p_query:query, p_kind:kind, p_offset:offset,
          }).abortSignal(signal);
          if (error) throw error;
          rows = data;
        }
        if (!signal.aborted) setPages(old => mergeSearchPage(old, rows, kind));
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }, kind ? 0 : 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [project, query, request]);

  const results = useMemo(() => {
    const all: SearchResult[] = [];
    for (const kind of searchKinds) {
      const page = pages[kind];
      if (!page) continue;
      const [group, Icon, href] = types[kind];
      for (const row of page.entries) {
        all.push({id:kind + "-" + row.id, group, label:row.label, href:href(row.id),
          hint:row.hint + (page.entries.some(r => r.label === row.label && r.id !== row.id) ? " · " + row.id.slice(-6) : ""),
          icon:<Icon className={iconClass} />});
      }
      if (page.more) all.push({id:"more-" + kind, group, more:kind, label:group + " 더 보기", href:"", icon:null});
    }
    for (const {href, label, icon:Icon} of NAV_ITEMS) {
      if (label.toLowerCase().includes(query)) all.push({id:"page-" + href, group:"화면", label, href, icon:<Icon className={iconClass} />});
    }
    return all;
  }, [query, pages]);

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
    if (result.more) {
      if (!loading) setRequest({kind:result.more, offset:pages[result.more]?.offset ?? 0});
      return;
    }
    onClose();
    router.push(result.href);
  }

  // 입력창에 포커스가 있는 채로 ↑↓·Enter를 받는다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!present || isImeComposing(event)) return; // 한글 조합 중 Enter는 글자 확정이다.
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
  }, [results, activeIndex, present, loading, pages]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <>
      {loading && <p role="status" className="p-2 text-xs text-zinc-400">검색 중…</p>}
      {failed && <button className="p-2 text-sm text-cyan-400" onMouseDown={e => e.preventDefault()} onClick={() => setRequest({...request})}>검색 실패 · 다시 시도</button>}
      {results.length === 0 && !loading && !failed ? (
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
                {result.hint && <span title={result.hint} className="max-w-[46%] truncate text-xs text-zinc-400">{result.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
