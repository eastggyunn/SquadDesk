import { demoBuilds, latest, type QaBuild, type QaCandidate, type QaItem } from "./build-qa";
import type { QaSource } from "./supabase/repositories/build-qa";
import type { Bug, Task } from "./types";

const key = "squaddesk-demo-qa-v1";
const conflict = () => { throw { code: "40001" }; };

function candidates(task: Task | undefined, previous: QaItem[]): QaCandidate[] {
  const draft: QaCandidate[] = [];
  if (task) {
    const checks = task.qaChecks?.length ? task.qaChecks : [{ label: "" }];
    checks.forEach(({ label }, index) => draft.push({
      source_type: "task", source_id: task.id, title: task.title,
      check_no: task.qaChecks?.length ? index + 1 : 0, label,
      relations: ["direct", "sprint"], previous_item: null,
    }));
  }
  for (const row of previous) {
    // 같은 문구가 두 번 있어도 각 순번이 별도의 검증 항목이다.
    const linked = draft.find(r => r.source_type === row.source_type && r.source_id === row.source_id
      && r.check_no === row.check_no && r.label === row.label);
    if (linked) {
      if (!linked.relations.includes("retest")) linked.relations.push("retest");
      linked.previous_item = row.id;
    } else {
      const { source_type, source_id, title, check_no, label } = row;
      draft.push({ source_type, source_id, title, check_no, label, relations: ["retest"], previous_item: row.id });
    }
  }
  return draft;
}

function assigneeId(name?: string) {
  return name ? "name:" + name : null;
}

export function demoQaMembers(tasks: Task[], bugs: Bug[]) {
  const names = new Set<string>();
  for (const item of [...tasks, ...bugs]) {
    if (item.assignee?.name) names.add(item.assignee.name);
  }
  return [{ id: "me", name: "나" }, ...Array.from(names, name => ({ id: assigneeId(name)!, name }))];
}

export function demoSource(build: QaBuild, tasks: Task[], bugs: Bug[]): QaSource {
  const taskById = new Map(tasks.map(t => [t.id, t]));
  const bugById = new Map(bugs.map(b => [b.id, b]));
  const bug = bugs.find(b => b.severity === "Blocker" && ["Open", "In Progress"].includes(b.status)) ?? bugs.at(-1);
  const seed: QaItem[] = bug ? demoBuilds.slice(1).map(b => ({
    id: b.id + "-" + bug.id, build_id: b.id, source_type: "bug", source_id: bug.id, title: bug.title,
    label: "", check_no: 0, previous_item: null, relations: [b.id === "demo-42" ? "fixed" : "found"],
    confirmed_at: b.created_at, confirmed_by: "me", status: null, assignee: null, severity: null,
    history: b.id === "demo-42" ? [{ build_id: b.id, version: b.version_label, revision: 1, reviewer: "me",
      reviewed_at: b.created_at, verdict: "recur", reason: "재실행 후 같은 문제가 다시 발생함" }] : [],
  })) : [];
  const readAll = (): QaItem[] => JSON.parse(localStorage.getItem(key) ?? "null") ?? seed;
  const preview = (all: QaItem[], ids: string[]) => {
    // 데모에서 새 빌드의 예시로만 최근 작업을 사용한다. 확정된 행은 원본 ID로 조회한다.
    const carried = all.filter(r => ids.includes(r.id) && demoBuilds.some(b =>
      b.id === r.build_id && b.created_at < build.created_at));
    if (carried.length !== ids.length) conflict();
    return candidates(tasks.at(-1), carried);
  };
  return {
    async earlier() {
      const ids = new Set(readAll().map(r => r.build_id));
      return demoBuilds.filter(b => b.created_at < build.created_at && ids.has(b.id));
    },
    async read(id) {
      const all = readAll();
      return all.filter(r => r.build_id === id).map(row => {
        const issue = row.source_type === "bug" ? bugById.get(row.source_id) : undefined;
        const item = row.source_type === "task" ? taskById.get(row.source_id) : issue;
        const other = all.filter(r => r.id !== row.id && r.source_type === row.source_type
          && r.source_id === row.source_id && (row.source_type === "bug" || r.id === row.previous_item));
        return { ...row, status: item?.status ?? null, severity: issue?.severity ?? null,
          assignee: assigneeId(item?.assignee?.name), history: [...row.history, ...other.flatMap(r => r.history)] };
      });
    },
    async preview(ids) {
      return preview(readAll(), ids);
    },
    async confirm(ids, expected) {
      const all = readAll();
      const rows = preview(all, ids);
      if (!rows.length || all.some(r => r.build_id === build.id)
          || JSON.stringify(rows) !== JSON.stringify(expected)) conflict();
      const confirmed_at = new Date().toISOString();
      const added: QaItem[] = rows.map(row => ({
        ...row, id: crypto.randomUUID(), build_id: build.id, confirmed_at, confirmed_by: "me",
        status: null, assignee: null, severity: null, history: [],
      }));
      localStorage.setItem(key, JSON.stringify([...all, ...added]));
    },
    async review(item, verdict, reason) {
      const all = readAll();
      const row = all.find(r => r.id === item.id && r.build_id === build.id);
      if (!row || row.history.length !== (latest(item)?.revision ?? 0)) return conflict();
      row.history.unshift({ revision: row.history.length + 1, build_id: build.id, version: build.version_label,
        reviewed_at: new Date().toISOString(), reviewer: "me", verdict, reason });
      localStorage.setItem(key, JSON.stringify(all));
    },
  };
}
