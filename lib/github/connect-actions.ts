"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import type { BuildSourceSetting, ProjectRepositoryRow } from "@/lib/supabase/schema";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import { tryCreateServiceSupabaseClient } from "@/lib/supabase/service";
import { getAuthorizationUrl, getInstallUrl, GitHubApiError, readGitHubUserSession, revokeUserToken } from "./app-auth";
import {
  findLatestSuccessfulRun,
  getGitHubUser,
  listUserInstallationRepositories,
  listRepositoryWorkflows,
  listRunArtifacts,
} from "./api";
import { insertBuilds } from "./builds-store";
import { buildsFromRun } from "./webhook";
import { GITHUB_CONNECT_COOKIE, GITHUB_USER_SESSION_COOKIE, type GitHubConnectCookie } from "./connect-cookie";

/**
 * 저장소 연결 server action (docs/design/github-build-integration.md §4.1, §4.3).
 * 게스트를 제외한 프로젝트 멤버 누구나 쓸 수 있고, 연결할 수 있는 설치는 설치 콜백에서
 * 본인이 접근 가능함을 검증한(github_installation_access) 설치뿐이다.
 */

type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string };

export type ConnectableRepository = { id: number; fullName: string; defaultBranch: string; isPrivate: boolean };
export type RepositoryWorkflow = { path: string; name: string };

const BUILD_SOURCES: BuildSourceSetting[] = ["artifact", "release", "both"];

type ServerClient = NonNullable<Awaited<ReturnType<typeof tryCreateServerSupabaseClient>>>;
type MemberCheck = { error: string } | { supabase: ServerClient; userId: string };

/**
 * 로그인·게스트·프로젝트 멤버·보관 여부를 확인한다. installationId를 주면 그 GitHub 설치에 대한
 * 접근 검증(설치 콜백이 남긴 github_installation_access)도 프로젝트 조회와 동시에 확인한다.
 */
async function requireConnectableMember(projectId: string, installationId?: number): Promise<MemberCheck> {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) return { error: "Supabase 설정 오류가 발생했습니다." };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  if (user.is_anonymous) return { error: "게스트 모드에서는 GitHub을 연결할 수 없습니다." };

  const [{ data: project }, installationAccess] = await Promise.all([
    supabase.from("projects").select("archived_at").eq("id", projectId).maybeSingle(),
    installationId === undefined
      ? Promise.resolve(null)
      : supabase
          .from("github_installation_access")
          .select("installation_id")
          .eq("installation_id", installationId)
          .maybeSingle(),
  ]);
  if (!project) return { error: "프로젝트 멤버만 저장소를 연결할 수 있습니다." };
  if (project.archived_at) return { error: "보관된 프로젝트에는 저장소를 연결할 수 없습니다." };
  if (installationAccess && !installationAccess.data) {
    return { error: "이 GitHub 계정에 대한 접근이 확인되지 않았습니다. 계정을 다시 연결해주세요." };
  }

  return { supabase, userId: user.id };
}

function describeError(error: unknown): string {
  if (error instanceof GitHubApiError)
    return `GitHub과 통신하지 못했습니다 (응답 ${error.status}). 잠시 후 다시 시도해주세요.`;
  return "요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.";
}

async function getConnectToken(userId: string, projectId: string, installationId: number): Promise<string | null> {
  const session = readGitHubUserSession((await cookies()).get(GITHUB_USER_SESSION_COOKIE)?.value);
  return session?.userId === userId && session.projectId === projectId && session.installationId === installationId
    ? session.token : null;
}

const REAUTHORIZE_ERROR = "GitHub 계정의 저장소 접근을 다시 확인해주세요.";

/** GitHub 앱 설치 화면으로 보낼 주소. 돌아올 때 확인할 일회용 state를 쿠키에 남긴다. */
export async function startGitHubInstall(projectId: string, installationId?: number): Promise<ActionResult<{ url: string }>> {
  const access = await requireConnectableMember(projectId, installationId);
  if ("error" in access) return { ok: false, error: access.error };

  const value: GitHubConnectCookie = { nonce: randomUUID(), projectId, userId: access.userId, installationId };
  (await cookies()).set(GITHUB_CONNECT_COOKIE, JSON.stringify(value), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 10 * 60,
    path: "/api/github",
  });
  return { ok: true, url: installationId === undefined ? getInstallUrl(value.nonce) : getAuthorizationUrl(value.nonce) };
}

export async function listConnectableRepositories(
  projectId: string,
  installationId: number
): Promise<ActionResult<{ repositories: ConnectableRepository[] }>> {
  const access = await requireConnectableMember(projectId, installationId);
  if ("error" in access) return { ok: false, error: access.error };
  const token = await getConnectToken(access.userId, projectId, installationId);
  if (!token) return { ok: false, error: REAUTHORIZE_ERROR };

  try {
    const repositories = await listUserInstallationRepositories(installationId, token);
    return {
      ok: true,
      repositories: repositories.map((repo) => ({
        id: repo.id,
        fullName: repo.full_name,
        defaultBranch: repo.default_branch,
        isPrivate: repo.private || repo.visibility === "internal",
      })),
    };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

export async function listRepositoryWorkflowOptions(
  projectId: string,
  installationId: number,
  repoId: number
): Promise<ActionResult<{ workflows: RepositoryWorkflow[] }>> {
  const access = await requireConnectableMember(projectId, installationId);
  if ("error" in access) return { ok: false, error: access.error };
  const token = await getConnectToken(access.userId, projectId, installationId);
  if (!token) return { ok: false, error: REAUTHORIZE_ERROR };

  try {
    const repositories = await listUserInstallationRepositories(installationId, token);
    if (!repositories.some((repo) => repo.id === repoId)) return { ok: false, error: REAUTHORIZE_ERROR };
    const workflows = await listRepositoryWorkflows(installationId, repoId);
    if (!workflows) return { ok: false, error: "이 저장소에 대한 앱 권한이 없습니다." };
    return {
      ok: true,
      workflows: workflows
        .filter((workflow) => workflow.state === "active")
        .map((workflow) => ({ path: workflow.path, name: workflow.name })),
    };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

async function importLatestBuilds(service: NonNullable<ReturnType<typeof tryCreateServiceSupabaseClient>>, link: ProjectRepositoryRow) {
  if (link.build_source === "release") return 0;
  const run = await findLatestSuccessfulRun(link.installation_id, link.repo_full_name, {
    workflowPath: link.workflow_path,
    branch: link.branch_filter,
  });
  if (!run) return 0;
  const artifacts = await listRunArtifacts(link.installation_id, link.repo_full_name, run.id);
  return insertBuilds(service, buildsFromRun(run, artifacts, link));
}

async function finishGitHubAuthorization(token: string) {
  await revokeUserToken(token);
  (await cookies()).delete(GITHUB_USER_SESSION_COOKIE);
}

export async function retryRepositoryImport(projectId: string, installationId: number, repoId: number): Promise<ActionResult<{ importedBuilds: number }>> {
  const access = await requireConnectableMember(projectId, installationId);
  if ("error" in access) return { ok: false, error: access.error };
  const service = tryCreateServiceSupabaseClient();
  const token = await getConnectToken(access.userId, projectId, installationId);
  if (!service || !token) return { ok: false, error: REAUTHORIZE_ERROR };

  try {
    const repos = await listUserInstallationRepositories(installationId, token);
    const repo = repos.find((item) => item.id === repoId);
    if (!repo) return { ok: false, error: REAUTHORIZE_ERROR };
    const { data: link, error } = await access.supabase.from("project_repositories").select("*")
      .eq("project_id", projectId).eq("installation_id", installationId).eq("repo_id", repoId)
      .is("disconnected_at", null).maybeSingle();
    if (error) throw error;
    if (!link) return { ok: false, error: "활성 저장소 연결을 찾지 못했습니다." };
    const importedBuilds = await importLatestBuilds(service, { ...link, repo_full_name: repo.full_name });
    await finishGitHubAuthorization(token);
    return { ok: true, importedBuilds };
  } catch (error) {
    console.error("[github-import-retry]", error);
    return { ok: false, error: describeError(error) };
  }
}

export async function connectRepository(input: {
  projectId: string;
  installationId: number;
  repoId: number;
  buildSource: BuildSourceSetting;
  workflowPath: string | null;
  branchFilter: string | null;
}): Promise<ActionResult<{ importedBuilds: number; importError?: string }>> {
  if (!BUILD_SOURCES.includes(input.buildSource)) return { ok: false, error: "빌드 소스 값이 올바르지 않습니다." };
  const access = await requireConnectableMember(input.projectId, input.installationId);
  if ("error" in access) return { ok: false, error: access.error };
  const token = await getConnectToken(access.userId, input.projectId, input.installationId);
  if (!token) return { ok: false, error: REAUTHORIZE_ERROR };
  const service = tryCreateServiceSupabaseClient();
  if (!service) return { ok: false, error: "서버 설정(SUPABASE_SERVICE_ROLE_KEY)이 없어 연결할 수 없습니다." };

  const workflowPath = input.workflowPath?.trim() || null;
  const branchFilter = input.branchFilter?.trim() || null;

  try {
    const repositories = await listUserInstallationRepositories(input.installationId, token);
    const repo = repositories.find((item) => item.id === input.repoId);
    if (!repo) return { ok: false, error: REAUTHORIZE_ERROR };
    const githubUser = await getGitHubUser(token);

    const { data: existing, error: lookupError } = await service
      .from("project_repositories")
      .select("id, disconnected_at, connected_by")
      .eq("project_id", input.projectId)
      .eq("repo_id", repo.id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (existing && !existing.disconnected_at) {
      return { ok: false, error: "이미 이 프로젝트에 연결된 저장소입니다." };
    }

    const settings = {
      installation_id: input.installationId,
      repo_full_name: repo.full_name,
      build_source: input.buildSource,
      workflow_path: workflowPath,
      branch_filter: branchFilter,
      connected_by: access.userId,
      verified_github_user_id: githubUser.id,
      disconnected_at: null,
    };
    // 해제했던 저장소를 다시 연결하면 같은 행을 되살린다 — 예전 빌드 이력이 그대로 이어진다.
    const { data: link, error } = existing
      ? await service.from("project_repositories").update(settings).eq("id", existing.id).select("*").single()
      : await service
          .from("project_repositories")
          .insert({ ...settings, project_id: input.projectId, repo_id: repo.id })
          .select("*")
          .single();
    if (error) throw error;
    try {
      const importedBuilds = await importLatestBuilds(service, link);
      await finishGitHubAuthorization(token);
      return { ok: true, importedBuilds };
    } catch (error) {
      console.error("[github-initial-import]", error);
      return { ok: true, importedBuilds: 0, importError: describeError(error) };
    }
  } catch (error) {
    console.error("[github-connect]", error);
    return { ok: false, error: describeError(error) };
  }
}
