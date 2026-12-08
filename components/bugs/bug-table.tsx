import type { KeyboardEvent } from "react";
import { Paperclip, SearchX } from "lucide-react";
import type { Bug } from "@/lib/types";
import { getAvatarColor } from "@/lib/avatar-color";
import { SeverityBadge } from "./severity-badge";
import { BugStatusIcon } from "./bug-status-icon";

const GRID_COLS = "md:grid-cols-[40px_92px_minmax(0,1fr)_120px_130px_90px_60px]";
/** 휴대폰은 두 줄 — 위는 제목, 아래는 치명도·발생 위치(담당자·등록일은 상세에서 본다). 상태 버튼은 두 줄에 걸친다. */
const MOBILE_ROW = "grid-cols-[28px_auto_minmax(0,1fr)] gap-y-1.5 max-md:py-2.5";

interface BugTableProps {
  bugs: Bug[];
  onSelectBug: (bug: Bug) => void;
  onToggleStatus: (bug: Bug) => void;
}

export function BugTable({ bugs, onSelectBug, onToggleStatus }: BugTableProps) {
  function handleRowKeyDown(event: KeyboardEvent<HTMLDivElement>, bug: Bug) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelectBug(bug);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800">
      <div
        className={`hidden ${GRID_COLS} gap-2 border-b md:grid border-zinc-800/60 bg-zinc-900/60 px-3 py-2 text-[11px] font-medium text-zinc-500`}
      >
        <span className="text-center">상태</span>
        <span>치명도</span>
        <span>버그 제목</span>
        <span>발생 위치</span>
        <span>담당자</span>
        <span>등록일</span>
      </div>

      {bugs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 bg-zinc-900/70 py-16">
          <SearchX className="h-10 w-10 text-zinc-700" />
          <p className="text-sm text-zinc-600">조건에 일치하는 버그 리포트가 없습니다.</p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/60">
        {bugs.map((bug) => {
          const isBlocker = bug.severity === "Blocker";
          const initials = bug.reporter.name.slice(0, 1);

          return (
            <div
              key={bug.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectBug(bug)}
              onKeyDown={(event) => handleRowKeyDown(event, bug)}
              className={`grid ${MOBILE_ROW} ${GRID_COLS} w-full cursor-pointer items-center gap-x-2 px-3 py-2 text-left transition-colors hover:bg-zinc-800/40 ${
                isBlocker ? "bg-red-500/[0.04]" : "bg-zinc-900/70"
              }`}
            >
              <span className="flex justify-center max-md:row-span-2 max-md:self-start">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleStatus(bug);
                  }}
                  title="Open ↔ Resolved 전환"
                  className="rounded p-0.5 transition-transform motion-icon-press"
                >
                  <BugStatusIcon status={bug.status} />
                </button>
              </span>
              <span className="max-md:col-start-2 max-md:row-start-2">
                <SeverityBadge severity={bug.severity} />
              </span>
              <span className="truncate text-sm text-zinc-100 max-md:col-span-2 max-md:col-start-2 max-md:row-start-1">
                {bug.title}
              </span>
              <span className="truncate text-xs text-zinc-500 max-md:col-start-3 max-md:row-start-2">{bug.location}</span>
              <span className="flex min-w-0 items-center gap-2 max-md:hidden">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(
                    bug.reporter.name
                  )}`}
                >
                  {initials}
                </span>
                <span className="truncate text-xs text-zinc-300">{bug.reporter.name}</span>
              </span>
              <span className="truncate text-xs text-zinc-500 max-md:hidden">{bug.createdAt}</span>
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
}
