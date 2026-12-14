"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { daysLate, dueGroup } from "@/lib/work-dates";
import { todayString } from "@/lib/sprint-utils";
import { STATUS_LABELS } from "@/lib/task-status";
import { taskHref, bugHref } from "@/lib/notifications";
import type { Task, Bug } from "@/lib/types";

type Work = {
  tasks: Pick<Task, "id" | "title" | "dueDate" | "status" | "priority">[];
  bugs: Pick<Bug, "id" | "title" | "severity">[];
};

async function loadWork(project: string, user: string, signal: AbortSignal) {
  const db = getBrowserSupabaseClient();
  const result: Work = { tasks: [], bugs: [] };
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await db.from("tasks").select("id,title,status,priority,due_date")
      .eq("project_id", project).eq("assignee_id", user).neq("status", "Done")
      .order("due_date").order("priority").order("id").range(offset, offset + 199).abortSignal(signal);
    if (error) throw error;
    result.tasks.push(...data.map(row => ({ ...row, dueDate: row.due_date ?? undefined })));
    if (data.length < 200) break;
  }
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await db.from("bugs").select("id,title,severity")
      .eq("project_id", project).or(`assignee_id.eq.${user},reporter_id.eq.${user}`)
      .in("status", ["Open", "In Progress"]).order("severity", { ascending: false }).order("id")
      .range(offset, offset + 199).abortSignal(signal);
    if (error) throw error;
    result.bugs.push(...data);
    if (data.length < 200) break;
  }
  return result;
}

export function PersonalWork({ project, user, demo }: { project: string | null; user: string | null; demo?: Work }) {
  const [work, setWork] = useState<Work>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!project || !user) return;
    const controller = new AbortController();
    setFailed(false);
    loadWork(project, user, controller.signal).then(result => {
      if (!controller.signal.aborted) setWork(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [project, user, retry]);
  const data = demo ?? work;
  if (failed) return <button onClick={() => setRetry(v => v + 1)}>내 업무 조회 실패 · 다시 시도</button>;
  if (!data) return <p>내 업무를 불러오는 중입니다…</p>;
  const today = todayString();
  const rowStyle = "flex items-center justify-between gap-3 border-t border-zinc-800 py-3 text-sm hover:text-cyan-400";
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      {([["late","기한 지남"],["today","오늘 마감"],["upcoming","예정"],["none","마감일 미정"]] as const).map(([key,label]) => {
        const tasks = data.tasks.filter(task => dueGroup(task.dueDate, today) === key);
        return (
          <section key={key} className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-5">
            <h2 className={key === "late" && tasks.length ? "mb-3 text-red-400" : "mb-3"}>{label} · {tasks.length}건</h2>
            {!tasks.length && <p className="text-sm text-zinc-400">해당 작업이 없습니다.</p>}
            {tasks.map(task => (
              <Link className={rowStyle} key={task.id} href={taskHref(task.id)}>
                <span className="min-w-0 break-words">{task.title}<small className="mt-1 block text-zinc-400">{STATUS_LABELS[task.status]} · {task.priority}</small></span>
                <span className="shrink-0 text-xs">{key === "late" && task.dueDate ? <span className="text-red-400">{daysLate(task.dueDate,today)}일 지연</span> : task.dueDate}</span>
              </Link>
            ))}
          </section>
        );
      })}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-5 md:col-span-2">
        <h2 className="mb-3">내가 담당하거나 등록한 미해결 버그 · {data.bugs.length}건</h2>
        {data.bugs.map(bug => <Link className={rowStyle} href={bugHref(bug.id)} key={bug.id}>{bug.title}<small>{bug.severity}</small></Link>)}
      </section>
    </div>
  );
}
