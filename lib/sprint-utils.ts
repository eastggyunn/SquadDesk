import type { Sprint } from "./types";

/** 기간이 정해진 스프린트. 기간 미정 스프린트는 시작일·종료일이 둘 다 null이다. */
export type DatedSprint = Sprint & { startDate: string; endDate: string };

export function isDatedSprint(sprint: Sprint): sprint is DatedSprint {
  return Boolean(sprint.startDate && sprint.endDate);
}

/** 오늘 날짜("YYYY-MM-DD", 로컬 기준). */
export function todayString() {
  return new Date().toLocaleDateString("sv-SE");
}

/** "YYYY-MM-DD"에 days일을 더한다(음수면 앞으로). */
export function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day + days).toLocaleDateString("sv-SE");
}

/** 시작일 순, 기간 미정 스프린트는 맨 뒤(이름 순). 칸반·관리 창·일정 화면이 모두 이 순서를 쓴다. */
export function compareSprints(a: Sprint, b: Sprint) {
  if (a.startDate && b.startDate) return a.startDate.localeCompare(b.startDate);
  if (a.startDate) return -1;
  if (b.startDate) return 1;
  return a.name.localeCompare(b.name);
}

export type SprintPhase = "undated" | "upcoming" | "running" | "ended";

/** 스프린트가 오늘 기준 어느 단계인지. 「진행 중」은 오늘이 기간 안에 있을 때만이다. */
export function getSprintPhase(sprint: Sprint, today = todayString()): SprintPhase {
  if (!isDatedSprint(sprint)) return "undated";
  if (today < sprint.startDate) return "upcoming";
  if (today > sprint.endDate) return "ended";
  return "running";
}

/**
 * 칸반이 처음 열릴 때 보여 줄 스프린트 — 오늘이 기간 안에 드는 스프린트, 없으면 앞으로 시작할
 * 가장 가까운 스프린트, 그것도 없으면 null. 「진행 중」 표시는 getSprintPhase로 따로 판단한다.
 */
export function findCurrentSprint(sprints: Sprint[], today = todayString()): Sprint | null {
  const dated = sprints.filter(isDatedSprint).sort(compareSprints);
  return (
    dated.find((sprint) => getSprintPhase(sprint, today) === "running") ??
    dated.find((sprint) => getSprintPhase(sprint, today) === "upcoming") ??
    null
  );
}

function formatMonthDay(date: string) {
  const [, month, day] = date.split("-");
  return `${Number(month)}월 ${Number(day)}일`;
}

/** "10월 1일 – 10월 14일", 기간 미정이면 "기간 미정" */
export function formatSprintRange(sprint: Sprint) {
  if (!isDatedSprint(sprint)) return "기간 미정";
  return `${formatMonthDay(sprint.startDate)} – ${formatMonthDay(sprint.endDate)}`;
}

/** 진행 중일 때 남은 일수(오늘 포함). 진행 중이 아니면 null. */
export function daysLeftInSprint(sprint: Sprint, today = todayString()) {
  if (!isDatedSprint(sprint) || today < sprint.startDate || today > sprint.endDate) return null;
  const ms = new Date(sprint.endDate).getTime() - new Date(today).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

/** "시작 전" · "9일 남음" · "종료됨" · "기간 미정" */
export function describeSprintPhase(sprint: Sprint, today = todayString()) {
  const daysLeft = daysLeftInSprint(sprint, today);
  if (daysLeft !== null) return `${daysLeft}일 남음`;
  return { undated: "기간 미정", upcoming: "시작 전", ended: "종료됨", running: "" }[getSprintPhase(sprint, today)];
}

/** fromSprint와 그 뒤에 시작하는(같은 날 포함) 기간이 있는 스프린트 — 일정 일괄 이동 대상. 기간 미정이면 빈 목록. */
export function sprintsFrom(sprints: Sprint[], fromSprintId: string): DatedSprint[] {
  const from = sprints.find((sprint) => sprint.id === fromSprintId);
  if (!from || !isDatedSprint(from)) return [];
  return sprints.filter(isDatedSprint).filter((sprint) => sprint.startDate >= from.startDate);
}

/** 일정 일괄 이동(데모 모드) — sprintsFrom 대상을 days일 민 새 날짜. 실데이터는 DB 함수 shift_sprints가 같은 일을 한다. */
export function planSprintShift(sprints: Sprint[], fromSprintId: string, days: number): DatedSprint[] {
  return sprintsFrom(sprints, fromSprintId).map((sprint) => ({
    ...sprint,
    startDate: addDays(sprint.startDate, days),
    endDate: addDays(sprint.endDate, days),
  }));
}
