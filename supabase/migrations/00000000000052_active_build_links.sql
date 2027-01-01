-- GitHub가 전달한 설치와 같은 연결만 조회한다.
create function public.active_build_links(p_repo_id bigint, p_installation_id bigint)
returns setof public.project_repositories
language sql stable security definer set search_path = '' as $$
  select r.* from public.project_repositories r
  join public.projects p on p.id = r.project_id
  join public.github_installations i on i.installation_id = r.installation_id
  where r.repo_id = p_repo_id and r.installation_id = p_installation_id
    and r.disconnected_at is null and p.archived_at is null and i.suspended_at is null
$$;
revoke all on function public.active_build_links(bigint,bigint) from public, anon, authenticated;
grant execute on function public.active_build_links(bigint,bigint) to service_role;

-- GitHub 응답 대기 중 상태가 바뀌어도 빌드와 알림을 만들지 않는다.
-- 기존 builds_repository_same_project 트리거가 먼저 잘못된 프로젝트 참조를 거부한다.
create function public.guard_active_build() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.project_repositories r
  join public.projects p on p.id = r.project_id
  join public.github_installations i on i.installation_id = r.installation_id
  where r.id = new.repository_id and r.project_id = new.project_id
    and r.disconnected_at is null and p.archived_at is null and i.suspended_at is null
  for share of r,p,i;
  if not found then return null; end if;
  return new;
end;
$$;
revoke all on function public.guard_active_build() from public, anon, authenticated;
create trigger guard_active_build before insert on public.builds
for each row execute function public.guard_active_build();
