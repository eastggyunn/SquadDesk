"use client";

import { GitBranch, Github, Layers, Settings2, Timer } from "lucide-react";
import type { Sprint } from "@/lib/types";
import type { BuildLinkRow, BuildRow, ProjectRepositoryRow } from "@/lib/supabase/schema";
import { ContextPanel, PanelDivider, PanelItem, PanelSection } from "@/components/layout/context-panel";
import { Tooltip } from "@/components/ui/tooltip";
import { ALL_FILTER, repoShortName } from "./build-list";

interface BuildsPanelProps {
  builds: BuildRow[];
  links: BuildLinkRow[];
  repositories: ProjectRepositoryRow[];
  sprints: Sprint[];
  repositoryFilter: string;
  onRepositoryFilterChange: (value: string) => void;
  branchFilter: string;
  onBranchFilterChange: (value: string) => void;
  sprintFilter: string;
  onSprintFilterChange: (value: string) => void;
  /** 저장소 설명(빌드 방식·워크플로·브랜치·연결한 사람) — 항목에 마우스를 올리면 툴팁으로 보인다. */
  describeRepository: (repository: ProjectRepositoryRow) => string;
  canManage: (repository: ProjectRepositoryRow) => boolean;
  onOpenSettings: (repository: ProjectRepositoryRow) => void;
}

/**
 * 빌드 화면의 글래스 패널 — 저장소(주 분류)·브랜치·스프린트로 거른다. 셋은 함께 적용된다.
 * 브랜치는 저장소마다 보통 하나만 받으므로(branch_filter), 빌드가 둘 이상의 브랜치에서 왔을 때만 보인다.
 */
export function BuildsPanel({
  builds,
  links,
  repositories,
  sprints,
  repositoryFilter,
  onRepositoryFilterChange,
  branchFilter,
  onBranchFilterChange,
  sprintFilter,
  onSprintFilterChange,
  describeRepository,
  canManage,
  onOpenSettings,
}: BuildsPanelProps) {
  const countBy = (predicate: (build: BuildRow) => boolean) => builds.filter(predicate).length;
  const branches = Array.from(new Set(builds.map((build) => build.branch).filter((branch): branch is string => !!branch))).sort();
  const buildIdsBySprint = new Map<string, Set<string>>();
  for (const link of links) {
    if (!link.sprint_id) continue;
    const ids = buildIdsBySprint.get(link.sprint_id) ?? new Set<string>();
    ids.add(link.build_id);
    buildIdsBySprint.set(link.sprint_id, ids);
  }

  return (
    <ContextPanel>
      <PanelSection title="저장소">
        <PanelItem
          active={repositoryFilter === ALL_FILTER}
          onClick={() => onRepositoryFilterChange(ALL_FILTER)}
          count={builds.length}
          icon={<Layers className="h-4 w-4 shrink-0 text-zinc-500" />}
        >
          모든 저장소
        </PanelItem>
        {repositories.map((repository) => (
          <Tooltip key={repository.id} label={describeRepository(repository)}>
            <div className={`group relative w-full ${repository.disconnected_at ? "opacity-50" : ""}`}>
              <PanelItem
                active={repositoryFilter === repository.id}
                onClick={() => onRepositoryFilterChange(repository.id)}
                count={countBy((build) => build.repository_id === repository.id)}
                icon={<Github className="h-4 w-4 shrink-0 text-zinc-500" />}
              >
                {repoShortName(repository)}
              </PanelItem>
              {canManage(repository) && (
                // 건수 자리 위에 겹쳐, 마우스를 올렸을 때만 설정 버튼이 보인다.
                <button
                  type="button"
                  onClick={() => onOpenSettings(repository)}
                  aria-label={`${repository.repo_full_name} 설정`}
                  className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md bg-surface-raised text-zinc-500 opacity-0 transition-[opacity,color] duration-150 hover:text-zinc-100 focus-visible:opacity-100 group-hover:opacity-100 touch:opacity-100"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </Tooltip>
        ))}
      </PanelSection>

      {branches.length > 1 && (
        <>
          <PanelDivider />
          <PanelSection title="브랜치">
            <PanelItem active={branchFilter === ALL_FILTER} onClick={() => onBranchFilterChange(ALL_FILTER)} count={builds.length}>
              모든 브랜치
            </PanelItem>
            {branches.map((branch) => (
              <PanelItem
                key={branch}
                active={branchFilter === branch}
                onClick={() => onBranchFilterChange(branch)}
                count={countBy((build) => build.branch === branch)}
                icon={<GitBranch className="h-4 w-4 shrink-0 text-zinc-500" />}
              >
                {branch}
              </PanelItem>
            ))}
          </PanelSection>
        </>
      )}

      {sprints.length > 0 && (
        <>
          <PanelDivider />
          <PanelSection title="스프린트">
            <PanelItem active={sprintFilter === ALL_FILTER} onClick={() => onSprintFilterChange(ALL_FILTER)} count={builds.length}>
              모든 스프린트
            </PanelItem>
            {sprints.map((sprint) => (
              <PanelItem
                key={sprint.id}
                active={sprintFilter === sprint.id}
                onClick={() => onSprintFilterChange(sprint.id)}
                count={buildIdsBySprint.get(sprint.id)?.size ?? 0}
                icon={<Timer className="h-4 w-4 shrink-0 text-zinc-500" />}
              >
                {sprint.name}
              </PanelItem>
            ))}
          </PanelSection>
        </>
      )}
    </ContextPanel>
  );
}
