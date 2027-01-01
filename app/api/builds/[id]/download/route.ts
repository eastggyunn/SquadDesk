import { NextResponse, type NextRequest } from "next/server";
import { GitHubApiError } from "@/lib/github/app-auth";
import { getDownloadUrl, getInstalledRepository, hasRepositoryReadAccess } from "@/lib/github/api";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import { tryCreateServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

/**
 * 빌드 다운로드 (docs/design/github-build-integration.md §4.5).
 * 프로젝트 멤버십과 현재 GitHub 저장소 권한을 확인한 후 서명 URL을 발급한다.
 * 받을 수 없으면 /builds?download=<사유>로 돌려보내 화면에서 안내한다.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const back = (reason: string) =>
    NextResponse.redirect(new URL(`/builds?download=${reason}`, request.nextUrl.origin));

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) return back("error");

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError && authError.name !== "AuthSessionMissingError") return back("error");
  if (!user) {
    const login = new URL("/login", request.nextUrl.origin);
    login.searchParams.set("redirectTo", request.nextUrl.pathname);
    return NextResponse.redirect(login);
  }

  const { data: build, error: buildError } = await supabase
    .from("builds")
    .select("id, project_id, repository_id, source, github_artifact_id, github_asset_id, expired_at")
    .eq("id", (await params).id)
    .maybeSingle();
  if (buildError) return back("error");
  if (!build) return back("not_found");
  if (build.expired_at) return back("expired");

  const { data: repository, error: repoError } = await supabase
    .from("project_repositories")
    .select("installation_id, repo_id, connected_by, verified_github_user_id, disconnected_at")
    .eq("id", build.repository_id)
    .eq("project_id", build.project_id)
    .maybeSingle();
  if (repoError) return back("error");
  if (!repository || repository.disconnected_at) return back("disconnected");

  try {
    const repo = await getInstalledRepository(repository.installation_id, repository.repo_id);
    if (!repo) return back("disconnected");
    if (repo.private !== false || repo.visibility !== "public") {
      if (!repository.connected_by || !repository.verified_github_user_id || !(await hasRepositoryReadAccess(
        repository.installation_id, repo, repository.verified_github_user_id
      ))) return back("verification");
    }
    const url = await getDownloadUrl(
      repository.installation_id,
      repo.full_name,
      build.source === "artifact"
        ? { kind: "artifact", artifactId: build.github_artifact_id! }
        : { kind: "release_asset", assetId: build.github_asset_id! }
    );
    if (url) return NextResponse.redirect(url, { headers: { "Cache-Control": "private, no-store" } });

    // 보관 기간이 지났다 — 다음부터 버튼을 비활성으로 보이게 기록한다(클라이언트는 이 칸을 못 쓴다).
    await tryCreateServiceSupabaseClient()
      ?.from("builds")
      .update({ expired_at: new Date().toISOString() })
      .eq("id", build.id);
    return back("expired");
  } catch (error) {
    if (error instanceof GitHubApiError && [401, 403, 404].includes(error.status)) return back("verification");
    if (error instanceof Error && error.name === "TimeoutError") return back("timeout");
    console.error("[build-download]", error instanceof Error ? error.name : "unknown");
    return back("error");
  }
}
