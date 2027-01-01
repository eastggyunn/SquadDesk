import type { BugSeverity, BugStatus, TaskPriority } from "./types";

type Base = { owner: string; unresolved: boolean };
export type BoardFilter = Base & { priority: TaskPriority | "ALL"; sprint: string; deadline: string };
export type IssueFilter = Base & { status: BugStatus | "ALL"; severity: BugSeverity | "ALL"; search: string };
export type Criteria = BoardFilter | IssueFilter;
export type SavedFilter = {
  id: string; user_id: string; project_id: string; updated_at: string;
  screen: "kanban" | "bugs"; name: string; criteria: Criteria;
};

export function sameConditions(a: Criteria, b: Criteria) {
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => b[key as keyof Criteria] === value);
}

export function invalidCondition(value: Criteria, owners: string[], sprints: string[]) {
  if (!["", "none", "me", ...owners].includes(value.owner)) return "담당자를 다시 선택해 주세요.";
  if ("sprint" in value && !["all", "backlog", "current", ...sprints].includes(value.sprint))
    return "삭제된 스프린트입니다. 다시 선택해 주세요.";
  return "";
}

export const boardPresets: {name:string; criteria:BoardFilter}[] = [
  {name:"내 담당 미해결", criteria:{owner:"me", unresolved:true, priority:"ALL", deadline:"", sprint:"all"}},
  {name:"이번 스프린트 지연", criteria:{owner:"", unresolved:true, priority:"ALL", deadline:"late", sprint:"current"}},
];
export const issuePresets: {name:string; criteria:IssueFilter}[] = [
  {name:"내 담당 미해결", criteria:{owner:"me", unresolved:true, severity:"ALL", status:"ALL", search:""}},
];
