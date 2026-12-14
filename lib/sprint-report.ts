import type { Task } from "./types";

export function sprintReport(tasks: Task[], today: string) {
  const pending = tasks.filter(task => task.status !== "Done");
  const completed = tasks.length - pending.length;
  const overdue = pending.filter(task => task.dueDate && task.dueDate < today);
  const checks = tasks.flatMap(task => task.qaChecks ?? []);
  return {
    completed,
    completion: tasks.length ? Math.round(100 * completed / tasks.length) : 0,
    overdue,
    pending,
    passed: checks.filter(item => item.done).length,
    checks: checks.length,
    unverified: tasks.filter(task => task.qaChecks?.some(item => !item.done)),
  };
}
