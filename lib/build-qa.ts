import type { BuildRow } from "./supabase/schema";

export type QaBuild = Pick<BuildRow, "id" | "project_id" | "name" | "version_label" | "created_at" | "expired_at" | "branch">;
export const relations = { direct: "직접 연결", sprint: "스프린트", found: "발견", fixed: "수정", retest: "재검증" };
export const verdicts = { pass: "통과", recur: "재발", hold: "보류" };
export type Verdict = keyof typeof verdicts;
export type QaCandidate = {
  source_type: "task" | "bug";
  source_id: string;
  title: string;
  label: string;
  check_no: number;
  relations: (keyof typeof relations)[];
  previous_item: string | null;
};
export type QaReview = {
  revision: number;
  build_id: string;
  version: string;
  reason: string;
  reviewed_at: string;
  reviewer: string | null;
  verdict: Verdict;
};
export type QaItem = QaCandidate & {
  id: string;
  build_id: string;
  confirmed_at: string;
  confirmed_by: string | null;
  assignee: string | null;
  status: string | null;
  severity: string | null;
  history: QaReview[];
};

export function latest(row: QaItem) {
  return row.history.find(entry => entry.build_id === row.build_id);
}
export function qaState(row: QaItem) {
  const verdict = latest(row)?.verdict;
  return verdict === "hold" || !verdict ? "pending" : verdict;
}
export function qaCounts(rows: QaItem[]) {
  const blockers = new Set<string>();
  const counts = { total: rows.length, pending: 0, pass: 0, recur: 0, blocker: 0 };
  for (const row of rows) {
    counts[qaState(row)]++;
    if (row.source_type === "bug" && row.severity === "Blocker" && (row.status === "Open" || row.status === "In Progress")) {
      blockers.add(row.source_id);
    }
  }
  counts.blocker = blockers.size;
  return counts;
}

export const demoBuilds: QaBuild[] = [43, 42, 41].map(number => ({
  id: "demo-" + number, version_label: "#" + number, name: "Windows 클라이언트", branch: "release/qa",
  project_id: "demo", created_at: new Date(Date.UTC(2026, 11, number - 15)).toISOString(),
  expired_at: number === 41 ? "2026-12-31" : null,
}));
