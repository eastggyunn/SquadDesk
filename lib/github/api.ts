import "server-only";
import { createAppJwt, getInstallationToken, invalidateInstallationToken, GITHUB_API, githubHeaders, GitHubApiError } from "./app-auth";
import { workflowPathOf, type GitHubArtifact, type GitHubWorkflowRun } from "./webhook";

/**
 * GitHub REST 호출. 저장소 연결에서는 사용자 토큰으로 앱과 사용자 모두의 접근 범위를 확인한다.
 */

async function request<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${GITHUB_API}${path}`, { headers: githubHeaders(token), signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!response.ok) throw new GitHubApiError(response.status, `GitHub API 호출 실패 (${path})`);
  return (await response.json()) as T;
}

async function installationRequest<T>(installationId: number, path: string): Promise<T> {
  try {
    return await request<T>(path, await getInstallationToken(installationId));
  } catch (error) {
    if (error instanceof GitHubApiError && [401, 403].includes(error.status)) invalidateInstallationToken(installationId);
    throw error;
  }
}

export type GitHubInstallationInfo = {
  id: number;
  account: { login: string; type: "User" | "Organization" };
  suspended_at: string | null;
};

export function getInstallation(installationId: number): Promise<GitHubInstallationInfo> {
  return request<GitHubInstallationInfo>(`/app/installations/${installationId}`, createAppJwt());
}

export type GitHubRepository = {
  id: number;
  full_name: string;
  default_branch: string;
  private: boolean;
  visibility?: "public" | "private" | "internal";
};

export async function listUserInstallationRepositories(installationId: number, userToken: string): Promise<GitHubRepository[]> {
  const repositories: GitHubRepository[] = [];
  for (let page = 1; ; page += 1) {
    const body = await request<{ repositories: GitHubRepository[] }>(
      `/user/installations/${installationId}/repositories?per_page=100&page=${page}`,
      userToken
    );
    repositories.push(...body.repositories);
    if (body.repositories.length < 100) return repositories;
  }
}

export function getGitHubUser(userToken: string): Promise<{ id: number }> {
  return request("/user", userToken);
}

export async function getInstalledRepository(installationId: number, repoId: number): Promise<GitHubRepository | null> {
  for (let page = 1; ; page += 1) {
    const { repositories } = await installationRequest<{ repositories: GitHubRepository[] }>(
      installationId,
      `/installation/repositories?per_page=100&page=${page}`
    );
    const repo = repositories.find((item) => item.id === repoId);
    if (repo) return repo;
    if (repositories.length < 100) return null;
  }
}

export async function hasRepositoryReadAccess(installationId: number, repo: GitHubRepository, accountId: number): Promise<boolean> {
  try {
    const account = await installationRequest<{ id: number; login: string }>(installationId, `/user/${accountId}`);
    if (account.id !== accountId) return false;
    const result = await installationRequest<{ permission: string; user: { id: number } }>(
      installationId,
      `/repos/${repo.full_name}/collaborators/${encodeURIComponent(account.login)}/permission`
    );
    return result.user?.id === accountId && ["read", "write", "admin"].includes(result.permission);
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 404) return false;
    throw error;
  }
}

export type GitHubWorkflow = { id: number; name: string; path: string; state: string };

/**
 * 저장소 id로 바로 워크플로 목록을 읽는다(이름 조회를 한 번 건너뛴다). 이 설치에서 앱에 허용되지 않은
 * 비공개 저장소면 GitHub이 404를 주므로 null. 공개 저장소는 설치와 무관하게 읽히지만 공개 정보라 문제없다
 * (연결 자체는 connectRepository가 설치의 저장소 목록으로 범위를 다시 확인한다).
 */
export async function listRepositoryWorkflows(
  installationId: number,
  repoId: number
): Promise<GitHubWorkflow[] | null> {
  try {
    const body = await installationRequest<{ workflows: GitHubWorkflow[] }>(
      installationId,
      `/repositories/${repoId}/actions/workflows?per_page=100`
    );
    return body.workflows;
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 404) return null;
    throw error;
  }
}

export async function listRunArtifacts(
  installationId: number,
  repoFullName: string,
  runId: number
): Promise<GitHubArtifact[]> {
  const body = await installationRequest<{ artifacts: GitHubArtifact[] }>(
    installationId,
    `/repos/${repoFullName}/actions/runs/${runId}/artifacts?per_page=100`
  );
  return body.artifacts;
}

/** 연결 직후 빈 목록을 피하려고 가져오는 최근 성공 실행(필터에 맞는 것). 없으면 null. */
export async function findLatestSuccessfulRun(
  installationId: number,
  repoFullName: string,
  filter: { workflowPath: string | null; branch: string | null }
): Promise<GitHubWorkflowRun | null> {
  const params = new URLSearchParams({ status: "success", per_page: "30" });
  if (filter.branch) params.set("branch", filter.branch);
  const body = await installationRequest<{ workflow_runs: GitHubWorkflowRun[] }>(
    installationId,
    `/repos/${repoFullName}/actions/runs?${params}`
  );
  return body.workflow_runs.find((run) => !filter.workflowPath || workflowPathOf(run) === filter.workflowPath) ?? null;
}

export type DownloadTarget = { kind: "artifact"; artifactId: number } | { kind: "release_asset"; assetId: number };

/**
 * 다운로드용 임시 서명 URL(수 분 유효)을 받는다. 파일은 우리 서버를 거치지 않는다.
 * GitHub이 410을 반환한 경우에만 만료로 처리한다.
 */
export async function getDownloadUrl(
  installationId: number,
  repoFullName: string,
  target: DownloadTarget
): Promise<string | null> {
  const path =
    target.kind === "artifact"
      ? `/repos/${repoFullName}/actions/artifacts/${target.artifactId}/zip`
      : `/repos/${repoFullName}/releases/assets/${target.assetId}`;
  const headers = githubHeaders(await getInstallationToken(installationId));
  if (target.kind === "release_asset") headers.Accept = "application/octet-stream";

  const response = await fetch(`${GITHUB_API}${path}`, { headers, redirect: "manual", signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (response.status === 401 || response.status === 403) invalidateInstallationToken(installationId);
  // 404는 권한 부족과 구별할 수 없어 만료를 확정하지 않는다.
  if (response.status === 410) return null;
  const location = response.headers.get("location");
  if (response.status >= 300 && response.status < 400 && location) return location;
  throw new GitHubApiError(response.status, `다운로드 주소 발급 실패 (${path})`);
}
