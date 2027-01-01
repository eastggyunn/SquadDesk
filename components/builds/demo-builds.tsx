"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { SegmentedIndicator } from "@/components/ui/segmented-indicator";
import { segmentedGroup } from "@/components/ui/button-styles";
import { useTasksStore } from "@/lib/store/tasks-store";
import { useBugsStore } from "@/lib/store/bugs-store";
import { demoBuilds } from "@/lib/build-qa";
import { demoQaMembers, demoSource } from "@/lib/demo-build-qa";
import { PageHeader } from "@/components/layout/page-header";
import { BuildQA } from "./build-qa";

export function DemoBuilds({target}: {target:string | null}) {
  const router = useRouter();
  const build = demoBuilds.find(b => b.id === target) ?? demoBuilds[0];
  const tasks = useTasksStore(s => s.tasks);
  const bugs = useBugsStore(s => s.bugs);
  const members = useMemo(() => demoQaMembers(tasks, bugs), [tasks, bugs]);
  const demo = useMemo(() => demoSource(build, tasks, bugs), [build, tasks, bugs]);
  return <div className="space-y-5">
    <div className="hidden md:block"><PageHeader title="빌드" description="데모 · 이 브라우저에 QA 판정이 남습니다. GitHub 연결은 실제 프로젝트에서 사용할 수 있어요." /></div>
    <p className="text-xs text-zinc-400 md:hidden">데모 · QA 판정은 이 브라우저에 저장됩니다.</p>
    <div className={segmentedGroup}>
      <SegmentedIndicator value={build.id} />
      {demoBuilds.map(b => <button key={b.id} onClick={() => router.push("/builds?build=" + b.id, {scroll:false})}
        aria-pressed={b === build} className="motion-segment relative whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium text-zinc-400 aria-pressed:text-zinc-50 sm:text-sm">
        빌드 {b.version_label}</button>)}
    </div>
    <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/80">
      <p className="p-4 text-sm font-medium">{build.name} · {build.branch}</p>
      <BuildQA key={build.id} build={build} demo={demo} members={members} />
    </div>
  </div>;
}
