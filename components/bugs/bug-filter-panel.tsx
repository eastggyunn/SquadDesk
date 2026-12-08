"use client";

import { LayoutGroup } from "framer-motion";
import { ListFilter } from "lucide-react";
import type { Bug, BugSeverity, BugStatus } from "@/lib/types";
import { ContextPanel, PanelDivider, PanelItem, PanelSection } from "@/components/layout/context-panel";
import { BugStatusIcon } from "./bug-status-icon";
import type { SeverityFilter, StatusFilter } from "./bug-toolbar";

const STATUSES: BugStatus[] = ["Open", "In Progress", "Resolved", "Closed"];
const SEVERITIES: BugSeverity[] = ["Blocker", "High", "Medium", "Low"];

const SEVERITY_DOTS: Record<BugSeverity, string> = {
  Blocker: "bg-red-400",
  High: "bg-orange-400",
  Medium: "bg-amber-400",
  Low: "bg-zinc-500",
};

interface BugFilterPanelProps {
  bugs: Bug[];
  statusFilter: StatusFilter;
  onStatusFilterChange: (value: StatusFilter) => void;
  severityFilter: SeverityFilter;
  onSeverityFilterChange: (value: SeverityFilter) => void;
}

/** 버그 화면의 글래스 패널 — 상태·치명도별 목록(건수 포함)으로 걸러 본다. 건수는 전체 버그 기준. */
export function BugFilterPanel({
  bugs,
  statusFilter,
  onStatusFilterChange,
  severityFilter,
  onSeverityFilterChange,
}: BugFilterPanelProps) {
  const countBy = <K extends keyof Bug>(key: K, value: Bug[K]) => bugs.filter((bug) => bug[key] === value).length;

  return (
    <ContextPanel>
      <LayoutGroup id="bug-status-filter">
        <PanelSection title="상태">
          <PanelItem
            active={statusFilter === "ALL"}
            onClick={() => onStatusFilterChange("ALL")}
            count={bugs.length}
            icon={<ListFilter className="h-4 w-4 shrink-0 text-zinc-500" />}
          >
            전체
          </PanelItem>
          {STATUSES.map((status) => (
            <PanelItem
              key={status}
              active={statusFilter === status}
              onClick={() => onStatusFilterChange(status)}
              count={countBy("status", status)}
              icon={<BugStatusIcon status={status} />}
            >
              {status}
            </PanelItem>
          ))}
        </PanelSection>
      </LayoutGroup>

      <PanelDivider />

      <LayoutGroup id="bug-severity-filter">
        <PanelSection title="치명도">
          <PanelItem active={severityFilter === "ALL"} onClick={() => onSeverityFilterChange("ALL")} count={bugs.length}>
            전체 치명도
          </PanelItem>
          {SEVERITIES.map((severity) => (
            <PanelItem
              key={severity}
              active={severityFilter === severity}
              onClick={() => onSeverityFilterChange(severity)}
              count={countBy("severity", severity)}
              icon={<span className={`h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOTS[severity]}`} />}
            >
              {severity}
            </PanelItem>
          ))}
        </PanelSection>
      </LayoutGroup>
    </ContextPanel>
  );
}
