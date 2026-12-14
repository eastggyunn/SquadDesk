import Link from "next/link";
import { taskHref } from "@/lib/notifications";
import { sprintReport } from "@/lib/sprint-report";
import { STATUS_LABELS } from "@/lib/task-status";
import type { Task, Sprint } from "@/lib/types";

export function SprintReport({ sprint, tasks, today }: { sprint: Sprint; tasks: Task[]; today: string }) {
  const report = sprintReport(tasks, today);
  const summary = [
    "완료 " + report.completed + "/" + tasks.length + "건 (" + report.completion + "%)",
    "미완료 " + report.pending.length + "건",
    "기한 지남 " + report.overdue.length + "건",
    "QA 통과 " + report.passed + "/" + report.checks,
  ];
  function download() {
    const lines = [
      sprint.name + " 회고 · " + today + " 기준", ...summary, "",
      ...tasks.flatMap(task => [
        "[" + STATUS_LABELS[task.status] + "] " + task.title + " · " + task.assignee.name + " · " + (task.dueDate ?? "마감일 미정"),
        ...(task.qaChecks ?? []).map(check => (check.done ? "  [x] " : "  [ ] ") + check.label),
      ]),
      "", "잘된 점", "", "개선할 점", "", "다음 스프린트에서 할 일",
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "sprint-" + sprint.name.replace(/[^가-힣a-zA-Z0-9_-]/g, "_") + "-" + today + ".txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <details className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium">{sprint.name} 회고 리포트 · {report.completion}% 완료</summary>
      <div className="my-3 flex flex-wrap gap-3 text-xs text-zinc-300">
        {summary.map(text => <span key={text}>{text}</span>)}
      </div>
      <p className="text-xs text-zinc-400">{today} 기준 · 필터와 관계없이 스프린트 전체 작업을 집계합니다.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {([["이월 후보", report.pending], ["QA 확인 필요", report.unverified]] as const).map(([label, rows]) => (
          <section key={label}>
            <h3 className="mb-2 font-medium">{label} · {rows.length}건</h3>
            {rows.map(task => <Link key={task.id} href={taskHref(task.id)} className="block break-words py-1 text-xs hover:text-cyan-400">
              {report.overdue.includes(task) && <span className="text-red-400">지연 · </span>}{task.title} · {task.assignee.name}
            </Link>)}
          </section>
        ))}
      </div>
      <button className="mt-3 text-sm text-cyan-400" type="button" onClick={download}>전체 리포트 다운로드 (.txt)</button>
    </details>
  );
}
