import { Search } from "lucide-react";
import type { BugSeverity, BugStatus } from "@/lib/types";
import { Switch } from "@/components/ui/switch";

export type SeverityFilter = BugSeverity | "ALL";
export type StatusFilter = BugStatus | "ALL";

interface BugToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  hideResolved: boolean;
  onHideResolvedChange: (value: boolean) => void;
}

/** 검색 + 해결됨 숨기기. 상태·치명도 필터는 글래스 패널(BugFilterPanel)에 있다. */
export function BugToolbar({
  search,
  onSearchChange,
  hideResolved,
  onHideResolvedChange,
}: BugToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="relative min-w-[200px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
        <input
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="제목, 발생 위치로 검색"
          className="w-full rounded-md border border-zinc-700 bg-zinc-950 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-500 focus:outline-none"
        />
      </div>

      <label className="flex shrink-0 items-center gap-2 text-sm text-zinc-400">
        해결됨 숨기기
        <Switch checked={hideResolved} onChange={onHideResolvedChange} />
      </label>
    </div>
  );
}
