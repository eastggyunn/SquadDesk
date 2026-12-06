"use client";

import { memo, useMemo } from "react";
import type { Task } from "@/lib/types";
import type { DatedSprint } from "@/lib/sprint-utils";
import { STATUS_BAR_COLORS } from "@/lib/task-status";
import {
  HEADER_HEIGHT,
  ROW_HEIGHT,
  SPRINT_ROW_HEIGHT,
  getRowLayout,
  getSpanLayout,
  getDateX,
  getPrimaryColumns,
  getSecondaryGroups,
  getTimelineWidth,
  type ScheduleRow,
  type TimelineRange,
  type ViewMode,
} from "./gantt-utils";
import { GanttBar } from "./gantt-bar";

interface GanttChartProps {
  rows: ScheduleRow[];
  /** 맨 위에 막대로 그릴 스프린트(기간이 있는 것만). */
  sprints: DatedSprint[];
  viewMode: ViewMode;
  range: TimelineRange;
  onSelectTask: (task: Task) => void;
}

function GanttChartComponent({ rows, sprints, viewMode, range, onSelectTask }: GanttChartProps) {
  const { columnsWithOffset, secondaryGroups, totalWidth } = useMemo(() => {
    const primaryColumns = getPrimaryColumns(viewMode, range);

    let cursor = 0;
    const withOffset = primaryColumns.map((column) => {
      const left = cursor;
      cursor += column.width;
      return { ...column, left };
    });

    return {
      columnsWithOffset: withOffset,
      secondaryGroups: getSecondaryGroups(viewMode, range),
      totalWidth: getTimelineWidth(viewMode, range),
    };
  }, [viewMode, range]);

  const todayX = useMemo(() => getDateX(new Date(), viewMode, range), [viewMode, range]);

  const taskLayouts = useMemo(
    () => rows.map((row) => ({ row, layout: getRowLayout(row, viewMode, range) })),
    [rows, viewMode, range]
  );

  const sprintLayouts = useMemo(
    () =>
      sprints.map((sprint) => ({
        sprint,
        layout: getSpanLayout(sprint.startDate, sprint.endDate, sprint.name, viewMode, range),
      })),
    [sprints, viewMode, range]
  );

  const totalHeight = sprints.length * SPRINT_ROW_HEIGHT + rows.length * ROW_HEIGHT;

  return (
    // hidden과 달리 clip은 스크롤 컨테이너를 만들지 않아 안쪽 sticky 헤더가 그대로 동작한다.
    <div className="relative shrink-0" style={{ width: totalWidth }}>
      <div
        className="sticky top-0 z-10 flex flex-col border-b border-zinc-800/60 bg-zinc-900/95"
        style={{ height: HEADER_HEIGHT }}
      >
        {secondaryGroups && (
          <div className="flex h-6 border-b border-zinc-800/40">
            {secondaryGroups.map((group) => (
              <div
                key={group.key}
                style={{ width: group.width }}
                className="flex shrink-0 items-center justify-center border-r border-zinc-800/40 text-[11px] font-medium text-zinc-500"
              >
                {group.label}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-1">
          {columnsWithOffset.map((column) => (
            <div
              key={column.key}
              style={{ width: column.width }}
              className={`flex shrink-0 items-center justify-center border-r border-zinc-800/40 ${
                column.isCurrent ? "bg-cyan-500/10" : ""
              } ${
                viewMode === "week"
                  ? `text-[11px] font-medium ${column.isCurrent ? "text-cyan-400" : "text-zinc-400"}`
                  : `text-sm font-medium ${column.isCurrent ? "text-cyan-400" : "text-zinc-200"}`
              }`}
            >
              {column.label}
            </div>
          ))}
        </div>
      </div>

      <div className="relative" style={{ height: totalHeight }}>
        {columnsWithOffset.map((column) => (
          <div
            key={column.key}
            className={`absolute inset-y-0 border-r border-zinc-800/30 ${
              column.isCurrent ? "bg-cyan-500/[0.04]" : ""
            }`}
            style={{ left: column.left, width: column.width }}
          />
        ))}

        {/* 막대 위에는 오되, 날짜 헤더(z-10)와 왼쪽 고정 작업 목록(z-20) 아래로 지나가야 가로·세로 스크롤 때 그 위를 가리지 않는다. */}
        <div className="absolute inset-y-0 z-[5] w-px bg-blue-500" style={{ left: todayX }} />

        {sprintLayouts.map(({ sprint, layout }, index) => (
          <div
            key={sprint.id}
            className={`relative bg-zinc-950/30 ${index === sprints.length - 1 ? "border-b border-zinc-700/70" : ""}`}
            style={{ height: SPRINT_ROW_HEIGHT }}
          >
            {layout && (
              <GanttBar layout={layout} size="sm" colorClassName="bg-cyan-500/25 ring-1 ring-inset ring-cyan-500/50" />
            )}
          </div>
        ))}

        {/* 자기 날짜 없이 스프린트 기간을 빌린 막대는 흐리게 — 실제 일정과 구분한다. */}
        {taskLayouts.map(({ row: { task, inferred }, layout }) => (
          <div key={task.id} className="relative border-b border-zinc-800/60" style={{ height: ROW_HEIGHT }}>
            {layout && (
              <GanttBar
                layout={layout}
                colorClassName={`${STATUS_BAR_COLORS[task.status]} ${inferred ? "opacity-40" : ""}`}
                onClick={() => onSelectTask(task)}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export const GanttChart = memo(GanttChartComponent);
