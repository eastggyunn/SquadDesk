import type { Bug, Task } from "./types";

/**
 * MyTasksWidget과 ProjectHealthWidget이 공유하는 "내 미완료 작업" 정의.
 * 실데이터에서는 담당자 ID를, 데모에서는 목업의 이름을 사용한다.
 */
export function isMyOpenTask(task: Task, myName: string, myId: string | null): boolean {
  return task.status !== "Done" && (myId ? task.assigneeId === myId : task.assignee.name === myName);
}

/** CriticalBugsWidget과 ProjectHealthWidget이 공유하는 "열린 치명적 버그" 정의. */
export function isOpenCriticalBug(bug: Bug): boolean {
  return (bug.severity === "Blocker" || bug.severity === "High") && bug.status !== "Resolved" && bug.status !== "Closed";
}

export interface TaskCompletion {
  done: number;
  total: number;
  percent: number;
}

/** 프로젝트 건강 요약과 (구)스프린트 요약이 같은 계산을 공유하도록 단일화한다. */
export function computeTaskCompletion(tasks: Task[]): TaskCompletion {
  const total = tasks.length;
  const done = tasks.filter((task) => task.status === "Done").length;
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}
