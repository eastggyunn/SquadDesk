"use client";

import { useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link2, X } from "lucide-react";
import { SPRING } from "@/lib/motion";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { ErrorAlert } from "@/components/ui/error-alert";

export interface LinkItem {
  id: string;
  title: string;
  /** 제목 오른쪽(상태 배지 등). */
  badge?: ReactNode;
}

interface LinkSectionProps {
  title: string;
  icon: ReactNode;
  /** 「문서 연결」처럼 버튼과 팝오버 머리말에 쓰는 말. */
  linkLabel: string;
  emptyText: string;
  linked: LinkItem[];
  /** 아직 연결하지 않은 선택지. */
  candidates: LinkItem[];
  error: string | null;
  onOpen: (id: string) => void;
  onLink: (id: string) => void;
  onUnlink: (id: string) => void;
  className?: string;
}

/**
 * 연결 목록 + 「연결」 팝오버(검색). 작업 서랍의 「연결된 문서」와 문서 화면의 「연결된 작업」이 같은 모양을 쓴다.
 * 항목을 누르면 그쪽으로 이동하고, X는 연결만 푼다(문서·작업 자체는 그대로).
 */
export function LinkSection({
  title,
  icon,
  linkLabel,
  emptyText,
  linked,
  candidates,
  error,
  onOpen,
  onLink,
  onUnlink,
  className = "",
}: LinkSectionProps) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = (needle ? candidates.filter((item) => item.title.toLowerCase().includes(needle)) : candidates).slice(0, 50);

  function closePicker() {
    setIsPickerOpen(false);
    setQuery("");
  }

  return (
    <section className={className} aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium text-zinc-200">
          {icon}
          {title}
          {linked.length > 0 && <span className="text-xs font-medium text-zinc-500">{linked.length}</span>}
        </h3>
        <button
          ref={anchorRef}
          type="button"
          onClick={() => (isPickerOpen ? closePicker() : setIsPickerOpen(true))}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-400 transition-[transform,color,background-color] duration-150 hover:bg-zinc-800 hover:text-zinc-200 motion-control-press"
        >
          <Link2 className="h-3.5 w-3.5" />
          {linkLabel}
        </button>
      </div>

      <ErrorAlert message={error} className="mt-3 !text-xs" />

      {linked.length === 0 && <p className="mt-3 text-sm text-zinc-500">{emptyText}</p>}

      <ul className={linked.length > 0 ? "mt-3 flex flex-col gap-1.5" : undefined}>
        <AnimatePresence initial={false}>
          {linked.map((item) => (
            <motion.li
              key={item.id}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0, transition: SPRING.exit }}
              transition={SPRING.collapse}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/80 py-1 pl-3 pr-1">
                <button
                  type="button"
                  onClick={() => onOpen(item.id)}
                  className="min-w-0 flex-1 truncate py-1 text-left text-xs text-zinc-200 transition-colors duration-150 hover:text-cyan-300"
                >
                  {item.title}
                </button>
                {item.badge}
                <button
                  type="button"
                  onClick={() => onUnlink(item.id)}
                  aria-label={`${item.title} 연결 해제`}
                  title="연결 해제"
                  className="rounded-md p-1.5 text-zinc-500 transition-[transform,color] duration-150 hover:text-zinc-200 motion-icon-press"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <AnchoredPopover
        open={isPickerOpen}
        onClose={closePicker}
        anchorRef={anchorRef}
        placement="bottom"
        align="end"
        widthClassName="w-72"
      >
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="제목으로 찾기"
          aria-label={`${linkLabel} 검색`}
          className="mb-2 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-500 focus:outline-none"
        />
        <ul className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
          {visible.length === 0 && (
            <li className="px-2 py-3 text-center text-xs text-zinc-500">연결할 수 있는 항목이 없습니다.</li>
          )}
          {visible.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  onLink(item.id);
                  closePicker();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-zinc-800"
              >
                <span className="min-w-0 flex-1 truncate text-xs text-zinc-200">{item.title}</span>
                {item.badge}
              </button>
            </li>
          ))}
        </ul>
      </AnchoredPopover>
    </section>
  );
}
