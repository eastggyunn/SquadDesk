"use client";

import { useRef, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import { isImeComposing } from "@/lib/ime";
import { searchSurface, toolbarSelect } from "@/components/ui/button-styles";
import { Select } from "@/components/ui/select";
import type { BugSeverity, BugStatus } from "@/lib/types";
import { Switch } from "@/components/ui/switch";

export type SeverityFilter = BugSeverity | "ALL";
export type StatusFilter = BugStatus | "ALL";

interface BugToolbarProps {
  members: { id: string; label: string }[];
  assignee: string;
  onAssigneeChange: (value: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  hideResolved: boolean;
  onHideResolvedChange: (value: boolean) => void;
}

/** 검색 + 해결됨 숨기기. 상태·치명도 필터는 글래스 패널(BugFilterPanel)에 있다. */
export function BugToolbar({
  members, assignee, onAssigneeChange,
  search,
  onSearchChange,
  hideResolved,
  onHideResolvedChange,
}: BugToolbarProps) {
  const field = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  return (
    <div className="bug-toolbar relative flex items-center gap-3">
      <div className="bug-controls flex min-w-0 items-center gap-3">
        <Select aria-label="담당자 필터" value={assignee} onChange={onAssigneeChange}
          wrapperClassName="min-w-0 w-40" className={toolbarSelect}
          icon={<UserRound className="h-4 w-4" />}
          options={[
            { value: "ALL", label: "모든 담당자" }, { value: "NONE", label: "미배정" },
            { value: "me", label: "내 담당" },
            ...members.filter(m => m.id !== "me").map(member => ({ value: member.id, label: member.label })),
          ]} />
        <label className="flex shrink-0 items-center gap-2 text-xs text-zinc-400 sm:text-sm">
          해결됨 숨기기
          <Switch label="해결됨 숨기기" checked={hideResolved} onChange={onHideResolvedChange} />
        </label>
      </div>
      <div className={searchSurface + " bug-search absolute right-0 w-36 focus-within:w-80 hover:bg-surface-hairline"}
        onFocus={() => setFocused(true)}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
        <input
          ref={field}
          maxLength={150}
          type="text"
          value={search}
          onChange={event => onSearchChange(event.target.value)}
          onKeyDown={event => {
            if (event.key !== "Escape" || isImeComposing(event)) return;
            event.preventDefault();
            onSearchChange("");
            event.currentTarget.blur();
          }}
          aria-label="제목, 발생 위치로 검색"
          placeholder={focused ? "제목, 발생 위치로 검색" : "버그 검색"}
          className="h-full w-full min-w-0 cursor-text bg-transparent pl-10 pr-8 text-zinc-100 outline-none placeholder:text-zinc-400 max-md:focus:text-base"
        />
        {search && (
          <button type="button" aria-label="버그 검색 지우기"
            onClick={() => { onSearchChange(""); field.current?.focus(); }}
            className="absolute right-1 rounded-full p-1.5 text-zinc-500 hover:bg-surface-hover">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
