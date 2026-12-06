"use client";

import { useId } from "react";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { segmentedGroup, segmentedItem, toggleChip } from "@/components/ui/button-styles";
import type { ScheduleGroup } from "./schedule-groups";

export type SprintFilterMode = "all" | "running" | "custom";

const MODE_OPTIONS: { value: SprintFilterMode; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "running", label: "진행 중" },
  { value: "custom", label: "직접 고르기" },
];

interface SprintFilterProps {
  mode: SprintFilterMode;
  onChangeMode: (mode: SprintFilterMode) => void;
  /** 고를 수 있는 모든 묶음(필터 전). */
  groups: ScheduleGroup[];
  pickedKeys: Set<string>;
  onTogglePicked: (key: string) => void;
}

/** 일정 화면에 보일 스프린트를 고른다 — 전체 / 진행 중 / 직접 고르기(스프린트 칩). */
export function SprintFilter({ mode, onChangeMode, groups, pickedKeys, onTogglePicked }: SprintFilterProps) {
  const indicatorId = useId();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className={segmentedGroup}>
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChangeMode(option.value)}
            className={`relative ${segmentedItem} border-transparent ${
              mode === option.value ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {mode === option.value && <SegmentedIndicator layoutId={indicatorId} />}
            <span className="relative">{option.label}</span>
          </button>
        ))}
      </div>

      {mode === "custom" &&
        groups.map(({ key, sprint }) => {
          const picked = pickedKeys.has(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={picked}
              onClick={() => onTogglePicked(key)}
              className={toggleChip(picked)}
            >
              {sprint?.name ?? "스프린트 없음"}
            </button>
          );
        })}
    </div>
  );
}
