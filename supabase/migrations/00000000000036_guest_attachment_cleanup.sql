-- 등록과 게스트 정리에서 같은 첨부 경계를 검사한다. 기존 행은 쓰기 전에 별도로 점검한다.
create function public.attachment_path_matches(p_project_id uuid, p_attachment_id uuid, p_path text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select split_part(p_path, '/', 1) = p_project_id::text
    and split_part(p_path, '/', 2) = p_attachment_id::text
    and split_part(p_path, '/', 3) <> ''
    and split_part(p_path, '/', 3) not in ('.', '..')
    and split_part(p_path, '/', 3) !~ '[^A-Za-z0-9._-]'
    and length(p_path) - length(replace(p_path, '/', '')) = 2;
$$;

create function public.attachment_target_matches(
  p_project_id uuid, p_target_type public.attachment_target_type, p_target_id uuid
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case p_target_type
    when 'task' then exists (
      select 1 from public.tasks where id = p_target_id and project_id = p_project_id
    )
    when 'bug' then exists (
      select 1 from public.bugs where id = p_target_id and project_id = p_project_id
    )
    when 'chat_message' then exists (
      select 1 from public.chat_messages where id = p_target_id and project_id = p_project_id
    )
    when 'asset_category' then exists (
      select 1 from public.asset_categories where id = p_target_id and project_id = p_project_id
    )
    else false
  end;
$$;

create function public.enforce_attachment_project()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.attachment_target_matches(new.project_id, new.target_type, new.target_id)
    or (new.storage_path is not null and not public.attachment_path_matches(new.project_id, new.id, new.storage_path))
  then
    raise exception '첨부 경로와 대상은 같은 프로젝트에 속해야 합니다.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.attachment_path_matches(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.attachment_target_matches(uuid, public.attachment_target_type, uuid) from public, anon, authenticated;
revoke all on function public.enforce_attachment_project() from public, anon, authenticated;
grant execute on function public.attachment_path_matches(uuid, uuid, text) to service_role;
grant execute on function public.attachment_target_matches(uuid, public.attachment_target_type, uuid) to service_role;

create trigger enforce_attachment_project
before insert or update of id, project_id, target_type, target_id, storage_path on public.attachments
for each row execute function public.enforce_attachment_project();

comment on column public.attachments.target_id is
  'target_type에 해당하는 같은 프로젝트의 작업, 버그, 채팅 메시지 또는 에셋 분류를 가리킨다.';

-- 프로젝트가 삭제된 후에도 Storage 성공이 확인될 때까지 경로를 보관한다.
create table public.guest_attachment_cleanup (
  attachment_id uuid primary key,
  project_id uuid not null,
  storage_path text not null,
  check (public.attachment_path_matches(project_id, attachment_id, storage_path))
);

alter table public.guest_attachment_cleanup enable row level security;
revoke all on table public.guest_attachment_cleanup from public, anon, authenticated, service_role;
grant select, delete on table public.guest_attachment_cleanup to service_role;

create or replace function public.purge_stale_guests(p_older_than interval default interval '3 days')
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest_ids uuid[];
  v_project_ids uuid[];
  invalid_attachment record;
begin
  perform pg_advisory_xact_lock(36, 1);

  select coalesce(array_agg(au.id), '{}') into v_guest_ids
  from auth.users au
  where au.is_anonymous and au.created_at < now() - p_older_than;

  if cardinality(v_guest_ids) = 0 then
    return;
  end if;

  -- 새 첨부나 멤버의 FK 검사가 끝날 때까지 기다린 뒤 정리 대상을 확정한다.
  perform 1 from public.projects p
  where exists (
    select 1 from public.project_members pm
    where pm.project_id = p.id and pm.user_id = any (v_guest_ids)
  )
  order by p.id for update;

  select coalesce(array_agg(distinct pm.project_id), '{}') into v_project_ids
  from public.project_members pm
  where pm.user_id = any (v_guest_ids)
    and not exists (
      select 1
      from public.project_members other
      join auth.users au on au.id = other.user_id
      where other.project_id = pm.project_id
        and not au.is_anonymous
        and not (other.user_id = any (public.demo_teammate_ids()))
    );

  for invalid_attachment in
    select a.id, a.project_id from public.attachments a
    where a.project_id = any (v_project_ids) and a.storage_path is not null
      and not (
        public.attachment_path_matches(a.project_id, a.id, a.storage_path)
        and public.attachment_target_matches(a.project_id, a.target_type, a.target_id)
      )
  loop
    raise warning 'Guest cleanup preserved file for attachment % in project %: invalid metadata',
      invalid_attachment.id, invalid_attachment.project_id;
  end loop;

  insert into public.guest_attachment_cleanup (attachment_id, project_id, storage_path)
  select a.id, a.project_id, a.storage_path from public.attachments a
  where a.project_id = any (v_project_ids) and a.storage_path is not null
    and public.attachment_path_matches(a.project_id, a.id, a.storage_path)
    and public.attachment_target_matches(a.project_id, a.target_type, a.target_id)
  on conflict (attachment_id) do nothing;

  delete from public.projects where id = any (v_project_ids);

  -- 남는 프로젝트의 유일한 owner가 게스트이면 기존 멤버를 먼저 승격한다.
  update public.project_members pm
  set role = 'owner'
  where pm.role <> 'owner'
    and not (pm.user_id = any (v_guest_ids))
    and not (pm.user_id = any (public.demo_teammate_ids()))
    and pm.project_id in (
      select g.project_id from public.project_members g
      where g.user_id = any (v_guest_ids) and g.role = 'owner'
        and not exists (
          select 1 from public.project_members o
          where o.project_id = g.project_id and o.role = 'owner' and not (o.user_id = any (v_guest_ids))
        )
    );

  delete from auth.users where id = any (v_guest_ids);

  -- DB를 먼저 배포해도 이전 Cron은 Storage를 직접 삭제하지 않는다.
  return;
end;
$$;
