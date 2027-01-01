"use client";

import { GuestExit } from "@/components/auth/guest-exit";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Info, Package, Plus } from "lucide-react";
import type { ProjectRepositoryRow } from "@/lib/supabase/schema";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useActiveProject } from "@/lib/supabase/use-active-project";
import { useProjectRepositories } from "@/lib/supabase/hooks/use-project-repositories";
import { useProjectMembers } from "@/lib/supabase/hooks/use-project-members";
import { useBuildBugs } from "@/lib/supabase/hooks/use-build-bugs";
import { useProjectBuilds } from "@/lib/supabase/hooks/use-project-builds";
import { useBuildLinks } from "@/lib/supabase/hooks/use-build-links";
import { useLinkableTasks } from "@/lib/supabase/hooks/use-linkable-tasks";
import { useSprints } from "@/lib/hooks/use-sprints";
import { useHasMounted } from "@/lib/hooks/use-has-mounted";
import { GITHUB_CONNECT_ERRORS } from "@/lib/github/connect-cookie";
import { useCurrentUser } from "@/components/providers/current-user-provider";
import { PageHeader } from "@/components/layout/page-header";
import { ErrorAlert } from "@/components/ui/error-alert";
import { primaryButton } from "@/components/ui/button-styles";
import { SPRING } from "@/lib/motion";
import { ALL_FILTER, BuildList } from "./build-list";
import { BuildsPanel } from "./builds-panel";
import { DemoBuilds } from "./demo-builds";
import { ConnectRepositoryModal } from "./connect-repository-modal";
import { RepositorySettingsModal } from "./repository-settings-modal";

const BUILD_SOURCE_LABELS: Record<ProjectRepositoryRow["build_source"], string> = {
  artifact: "Actions artifact",
  release: "Release",
  both: "Artifact + Release",
};

/** 다운로드 라우트(/api/builds/[id]/download)가 돌려보낼 때 붙이는 ?download= 사유. */
const DOWNLOAD_ERRORS: Record<string, string> = {
  timeout: "GitHub 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.",
  expired: "보관 기간이 지난 빌드라 다운로드할 수 없습니다.",
  disconnected: "저장소 연결이 해제되어 이 빌드를 다운로드할 수 없습니다.",
  verification: "비공개 저장소 권한을 확인할 수 없습니다. 접근 권한이 있는 계정으로 저장소를 다시 연결해주세요.",
  not_found: "빌드를 찾을 수 없습니다. 이 프로젝트의 멤버인지 확인해주세요.",
  error: "다운로드 주소를 받지 못했습니다. 잠시 후 다시 시도해주세요.",
};

export function BuildsView() {
  const supabaseMode = isSupabaseConfigured();
  const { id: currentUserId, isGuest } = useCurrentUser();
  const hasMounted = useHasMounted();
  const { activeProject } = useActiveProject();
  const projectId = supabaseMode ? (activeProject?.id ?? null) : null;
  const { repositories, installations, isLoading, error, reload } = useProjectRepositories(projectId);
  const members = useProjectMembers(projectId);
  const { links, error: linksError, link, unlink } = useBuildLinks(projectId);
  const { byBuild, error: bugError, loading: loadingBugs, refresh: refreshBugs } = useBuildBugs(projectId);
  const [highlightBuildId, setHighlightBuildId] = useState<string | null>(null);
  const { builds, isLoading: isLoadingBuilds, error: buildsError } = useProjectBuilds(projectId, [
    ...(highlightBuildId ? [highlightBuildId] : []), ...byBuild.keys(), ...links.map(row => row.build_id),
  ]);
  const { tasks, error: taskError } = useLinkableTasks(projectId);
  const { sprints } = useSprints(projectId);

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [modalInstallationId, setModalInstallationId] = useState<number | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const [connectedMessage, setConnectedMessage] = useState<string | null>(null);
  const [repositoryFilter, setRepositoryFilter] = useState(ALL_FILTER);
  const [branchFilter, setBranchFilter] = useState(ALL_FILTER);
  const [sprintFilter, setSprintFilter] = useState(ALL_FILTER);
  const [settingsRepository, setSettingsRepository] = useState<ProjectRepositoryRow | null>(null);

  // 설치 콜백(?connect= / ?github=), 다운로드 실패(?download=), 빌드 알림(?build=),
  // 칸반의 "빌드 N개"(?sprint=)가 붙인 값을 한 번 읽고 주소에서 지운다.
  useEffect(() => {
    // 프로젝트 전환이 끝난 화면에서 대상 ID를 소비한다.
    if (!projectId || searchParams.get("project")) return;
    const connect = searchParams.get("connect");
    const githubError = searchParams.get("github");
    const downloadError = searchParams.get("download");
    const buildId = searchParams.get("build");
    const sprintId = searchParams.get("sprint");
    if (!connect && !githubError && !downloadError && !buildId && !sprintId) return;
    if (sprintId) setSprintFilter(sprintId);
    if (downloadError) setCallbackError(DOWNLOAD_ERRORS[downloadError] ?? DOWNLOAD_ERRORS.error);
    if (buildId) {
      if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(buildId)) {
        setHighlightBuildId(buildId.toLowerCase());
        setRepositoryFilter(ALL_FILTER);
        setBranchFilter(ALL_FILTER);
        setSprintFilter(ALL_FILTER);
      } else setCallbackError(DOWNLOAD_ERRORS.not_found);
    }
    if (connect && Number(connect) > 0) {
      setModalInstallationId(Number(connect));
      setIsModalOpen(true);
      void reload();
    }
    if (githubError) setCallbackError(GITHUB_CONNECT_ERRORS[githubError] ?? GITHUB_CONNECT_ERRORS.auth);
    router.replace(pathname);
  }, [searchParams, router, pathname, reload, projectId]);

  if (!supabaseMode) {
    return hasMounted ? <DemoBuilds target={searchParams.get("build")} /> : null;
  }
  // 활성 프로젝트는 localStorage에서 마운트 후에 정해진다 — 그 전에 "프로젝트 없음"이 번쩍이지 않게 기다린다.
  if (!hasMounted) return null;
  if (!projectId) {
    return <Notice>소속된 프로젝트가 없습니다. 프로젝트 관리자에게 초대를 요청해주세요.</Notice>;
  }

  const activeRepositories = repositories.filter((repo) => !repo.disconnected_at);
  const memberName = (userId: string | null) => members.find((member) => member.id === userId)?.name ?? "알 수 없음";
  // 설정 변경·해제는 연결한 본인과 소유자만(RLS도 같은 규칙) — 나머지에겐 버튼을 보이지 않는다.
  const canManage = (repo: ProjectRepositoryRow) =>
    !repo.disconnected_at && !isGuest && (repo.connected_by === currentUserId || activeProject?.role === "owner");
  const describeRepository = (repo: ProjectRepositoryRow) =>
    [
      repo.repo_full_name,
      repo.disconnected_at ? "연결 해제됨" : BUILD_SOURCE_LABELS[repo.build_source],
      repo.workflow_path?.split("/").pop(),
      repo.branch_filter,
      `연결: ${memberName(repo.connected_by)}`,
    ]
      .filter(Boolean)
      .join(" · ");

  function openModal() {
    setModalInstallationId(null);
    setConnectedMessage(null);
    setIsModalOpen(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        panelLabel="필터" title="빌드"
        description="GitHub에 push하면 성공한 CI 빌드가 자동으로 올라옵니다"
        action={
          <button type="button" onClick={openModal} disabled={isGuest} className={primaryButton}>
            <Plus className="h-4 w-4" />
            저장소 연결
          </button>
        }
      />

      {projectId && <button type="button" className="self-start text-sm text-cyan-400 disabled:text-zinc-400"
        disabled={loadingBugs} onClick={refreshBugs}>{loadingBugs ? "연결된 버그 조회 중…" : "빌드별 버그 새로고침"}</button>}
      {isGuest && <Notice>게스트 모드에서는 GitHub을 연결할 수 없습니다.</Notice>}
      {isGuest && <GuestExit destination="/builds" />}
      <ErrorAlert message={callbackError ?? error ?? buildsError ?? linksError ?? bugError ?? taskError ?? null} />
      <AnimatePresence initial={false}>
        {connectedMessage && (
          <motion.div
            key="connected-message"
            // 부모 flex gap(24px)까지 함께 접어야 목록이 한 번에 부드럽게 밀린다.
            initial={{ height: 0, opacity: 0, marginTop: -24 }}
            animate={{ height: "auto", opacity: 1, marginTop: 0 }}
            exit={{ height: 0, opacity: 0, marginTop: -24 }}
            transition={SPRING.collapse}
            className="overflow-hidden"
          >
            <p className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {connectedMessage}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {repositories.length === 0 && !isLoading && !error && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-zinc-800 px-6 py-14 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-800/60 text-zinc-400">
            <Package className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-medium text-zinc-200">아직 연결된 저장소가 없습니다</p>
            <p className="mt-1 text-xs text-zinc-500">
              GitHub 저장소를 연결하면 push할 때마다 성공한 빌드가 여기에 자동으로 올라옵니다.
            </p>
          </div>
        </div>
      )}

      {highlightBuildId && !isLoadingBuilds && !buildsError && !builds.some(row => row.id === highlightBuildId) &&
        <Notice>{DOWNLOAD_ERRORS.not_found}</Notice>}
      {repositories.length > 0 && (!buildsError || builds.length > 0) && (
        <BuildList
          members={members}
          byBuild={byBuild}
          builds={builds}
          repositories={repositories}
          isLoading={isLoadingBuilds}
          highlightBuildId={highlightBuildId}
          links={links}
          tasks={tasks}
          sprints={sprints}
          repositoryFilter={repositoryFilter}
          branchFilter={branchFilter}
          sprintFilter={sprintFilter}
          onLink={(buildId, target) => void link(buildId, target)}
          onUnlink={(linkId) => void unlink(linkId)}
        />
      )}

      {(isLoading || repositories.length > 0) && (
        <BuildsPanel
          builds={builds}
          links={links}
          repositories={repositories}
          sprints={sprints}
          repositoryFilter={repositoryFilter}
          onRepositoryFilterChange={setRepositoryFilter}
          branchFilter={branchFilter}
          onBranchFilterChange={setBranchFilter}
          sprintFilter={sprintFilter}
          onSprintFilterChange={setSprintFilter}
          describeRepository={describeRepository}
          canManage={canManage}
          onOpenSettings={setSettingsRepository}
        />
      )}

      <RepositorySettingsModal
        repository={settingsRepository}
        projectId={projectId}
        onClose={() => setSettingsRepository(null)}
        onChanged={(message) => {
          setSettingsRepository(null);
          setConnectedMessage(message);
          void reload();
        }}
      />

      <ConnectRepositoryModal
        open={isModalOpen}
        projectId={projectId}
        installations={installations}
        initialInstallationId={modalInstallationId}
        connectedRepoIds={activeRepositories.map((repo) => repo.repo_id)}
        onClose={() => setIsModalOpen(false)}
        onConnected={(importedBuilds, importError, retry) => {
          if (!importError) setIsModalOpen(false);
          setConnectedMessage(
            importError ? "저장소를 연결했습니다. 최근 빌드 가져오기를 다시 시도할 수 있습니다."
              : retry ? `최근 빌드 확인을 마쳤습니다. 새 빌드 ${importedBuilds}개를 가져왔습니다.`
              : importedBuilds > 0
              ? `저장소를 연결했습니다. 최근 빌드 ${importedBuilds}개를 가져왔습니다.`
              : "저장소를 연결했습니다. 다음 빌드부터 자동으로 올라옵니다."
          );
          void reload();
        }}
      />
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-3">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
      <p className="text-sm text-zinc-400">{children}</p>
    </div>
  );
}
