import { SearchX } from "lucide-react";
import type { Bug } from "@/lib/types";
import { getAvatarColor } from "@/lib/avatar-color";
import { SeverityBadge } from "./severity-badge";
import { BugStatusIcon } from "./bug-status-icon";

interface BugTableProps {
  bugs: Bug[];
  onSelectBug: (bug: Bug) => void;
  onToggleStatus: (bug: Bug) => void;
}

export function BugTable({ bugs, onSelectBug, onToggleStatus }: BugTableProps) {
  return (
    <div className="bug-list overflow-hidden rounded-xl border border-zinc-800">
      <div className="bug-grid bug-heading gap-2 border-b border-zinc-800/60 bg-zinc-900/60 px-3 py-2 text-xs font-medium text-zinc-500">
        <span className="text-center">상태</span>
        <span>치명도</span>
        <span>버그 제목</span>
        <span className="bug-extra">발생 위치</span>
        <span className="bug-extra">등록자</span>
        <span>담당자</span>
      </div>

      {bugs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 bg-zinc-900/70 py-16">
          <SearchX className="h-10 w-10 text-zinc-700" />
          <p className="text-sm text-zinc-400">조건에 일치하는 버그 리포트가 없습니다.</p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/60">
          {bugs.map((bug) => {
            const isBlocker = bug.severity === "Blocker";
            const assignee = bug.assignee?.name ?? "미배정";
            const initials = assignee.slice(0, 1);

            return (
              <div
                key={bug.id}
                className={`bug-grid relative w-full cursor-pointer items-center gap-x-2 px-3 py-2 text-left transition-colors hover:bg-zinc-800/40 ${
                  isBlocker ? "bg-red-500/[0.04]" : "bg-zinc-900/70"
                }`}
              >
                <span className="bug-status flex justify-center">
                  <button
                    type="button"
                    onClick={() => onToggleStatus(bug)}
                    title={["Resolved", "Closed"].includes(bug.status) ? "버그 다시 열기" : "해결됨으로 변경"}
                    aria-label={["Resolved", "Closed"].includes(bug.status) ? "버그 다시 열기" : "해결됨으로 변경"}
                    className="relative z-10 rounded-lg p-2 transition-transform motion-icon-press"
                  >
                    <BugStatusIcon status={bug.status} />
                  </button>
                </span>
                <span>
                  <SeverityBadge severity={bug.severity} />
                </span>
                <button type="button" onClick={() => onSelectBug(bug)}
                  className="bug-title min-w-0 text-left after:absolute after:inset-0">
                  <span className="block truncate text-sm font-medium text-zinc-100" title={bug.title}>{bug.title}</span>
                  <span className="block truncate text-xs text-zinc-500">등록일 {bug.createdAt}</span>
                </button>
                <span className="bug-extra truncate text-xs text-zinc-500">{bug.location}</span>
                <span className="bug-extra truncate text-xs text-zinc-400">{bug.reporter.name}</span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="bug-label shrink-0 text-xs text-zinc-400">담당자</span>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${getAvatarColor(
                      assignee
                    )}`}
                  >
                    <span aria-hidden="true">{initials}</span>
                  </span>
                  <span className="truncate text-xs text-zinc-300">{assignee}</span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
