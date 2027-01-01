"use client";

import { Select } from "@/components/ui/select";
import { CalendarDays, LocateFixed } from "lucide-react";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import type { ViewMode } from "./gantt-utils";
import { segmentedGroup, segmentedItem } from "@/components/ui/button-styles";

const MODE_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: "week", label: "주" },
  { value: "month", label: "월" },
  { value: "quarter", label: "분기" },
];

interface ViewModeControlsProps {
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  months: string[];
  selectedMonth: string;
  onChangeMonth: (month: string) => void;
  onToday: () => void;
}

export function ViewModeControls({ viewMode, onChangeViewMode, onToday, months, selectedMonth, onChangeMonth }: ViewModeControlsProps) {
  return (
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 max-md:ml-0 max-md:w-full max-md:justify-between" role="group" aria-label="일정 보기">
      <div className={segmentedGroup}>
        {months.length > 0 && (
          <>
            <Select aria-label="일정이 있는 달로 이동" value={selectedMonth} onChange={onChangeMonth}
              icon={<CalendarDays className="h-4 w-4 max-md:hidden" />}
              className="h-[30px] rounded-lg px-2 max-md:gap-1 max-md:px-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 aria-expanded:bg-zinc-800"
              options={[...new Set([...months, selectedMonth])].sort().map(value => {
                const [year, month] = value.split("-");
                return { value, label: year + "년 " + Number(month) + "월" };
              })}
            />
            <span className="h-4 w-px bg-zinc-800" />
          </>
        )}
        <button
          type="button"
          aria-label="오늘" title="오늘" onClick={onToday}
          className={`${segmentedItem} flex items-center gap-1.5 border-transparent text-cyan-400 hover:bg-zinc-800 max-md:px-2`}
        >
          <LocateFixed className="h-3.5 w-3.5" />
          <span className="max-md:hidden">오늘</span>
        </button>
      </div>
      <div className={segmentedGroup}>
        <SegmentedIndicator value={viewMode} />
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={viewMode === option.value}
            onClick={() => onChangeViewMode(option.value)}
            className={`relative ${segmentedItem} max-md:px-2 border-transparent ${
              viewMode === option.value ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <span className="relative">{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
