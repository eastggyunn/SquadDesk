-- 기존 연결은 검증 이력이 없으므로 비공개 빌드 공유에는 다시 연결해야 한다.
alter table public.project_repositories
  add column verified_github_user_id bigint check (verified_github_user_id > 0);

revoke update on public.project_repositories from public, anon, authenticated;
grant update (build_source, workflow_path, branch_filter, disconnected_at)
  on public.project_repositories to authenticated;
