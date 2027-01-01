-- 소유자와 화면은 생성 후 변경할 수 없다. 멤버 자격 삭제 시 개인 필터도 제거한다.
create table public.personal_filters (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null default auth.uid(),
  screen text not null check(screen in ('kanban','bugs')),
  name text not null check (name=btrim(name) and char_length(name) between 1 and 40 and name ~ '[^[:space:]]'),
  criteria jsonb not null,
  updated_at timestamptz not null default clock_timestamp(),
  foreign key(project_id,user_id) references public.project_members(project_id,user_id) on delete cascade,
  check (jsonb_typeof(criteria)='object' and criteria ?& array['owner','unresolved']
    and jsonb_typeof(criteria->'unresolved')='boolean'
    and ((criteria->>'owner') in ('','none','me') or (criteria->>'owner') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    and case when screen='kanban' then
      criteria - array['owner','unresolved','priority','sprint','deadline']='{}'
      and criteria->>'priority' in ('ALL','High','Medium','Low')
      and criteria->>'deadline' in ('','late','today','upcoming','none')
      and (criteria->>'sprint' in ('current','all','backlog') or (criteria->>'sprint') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    else
      criteria - array['owner','unresolved','status','severity','search']='{}'
      and criteria->>'status' in ('ALL','Open','In Progress','Resolved','Closed')
      and criteria->>'severity' in ('ALL','Blocker','High','Medium','Low')
      and jsonb_typeof(criteria->'search')='string' and char_length(criteria->>'search')<=150
    end is true and (criteria->>'owner') is not null)
);
create unique index personal_filters_name on public.personal_filters(project_id,user_id,screen,lower(name));
alter table public.personal_filters enable row level security;
revoke all on public.personal_filters from public,anon,authenticated;
grant select,delete,insert(project_id,screen,name,criteria),update(name,criteria) on public.personal_filters to authenticated;
create policy filter_read on public.personal_filters for select to authenticated
  using (user_id=auth.uid() and public.is_project_member(project_id));
create policy filter_write on public.personal_filters for all to authenticated
  using (user_id=auth.uid() and public.is_project_writable(project_id))
  with check (user_id=auth.uid() and public.is_project_writable(project_id));
create function public.validate_personal_filter() returns trigger language plpgsql set search_path='' as $$
begin
  if new.criteria->>'owner' not in ('','none','me') and not exists(
    select 1 from public.project_members where project_id=new.project_id and user_id::text=new.criteria->>'owner'
  ) then raise invalid_parameter_value; end if;
  if new.screen='kanban' and new.criteria->>'sprint' not in ('all','backlog','current') and not exists(
    select 1 from public.sprints where project_id=new.project_id and id::text=new.criteria->>'sprint'
  ) then raise invalid_parameter_value; end if;
  new.updated_at:=clock_timestamp();
  return new;
end $$;
create trigger personal_filter_check before insert or update on public.personal_filters
  for each row execute function public.validate_personal_filter();

-- 한 그룹당 5개와 다음 페이지 확인용 한 행. 제목·위치만 전달하고 파일, 본문, 이메일은 읽지 않는다.
create function public.search_workspace(p_project uuid,p_query text,p_kind text default null,p_offset int default 0)
returns table(kind text,id uuid,label text,hint text) language sql stable security invoker set search_path='' as $$
  with needle as (select lower(btrim(p_query)) q where public.is_project_member(p_project)
     and char_length(btrim(p_query)) between 1 and 150),
  source as (
    select 'task' k,t.id,t.title,concat_ws(' · ',t.status,s.name) detail,t.updated_at stamp
      from public.tasks t left join public.sprints s on s.id=t.sprint_id and s.project_id=t.project_id
      cross join needle n where t.project_id=p_project and strpos(lower(t.title),n.q)>0
    union all
    select 'bug',g.id,g.title,concat_ws(' · ',g.status,g.location),g.updated_at from public.bugs g,needle n
      where g.project_id=p_project and strpos(lower(g.title),n.q)>0
    union all
    select 'document',d.id,d.title,coalesce(parent.title,'최상위')||' · '||d.kind,d.updated_at
      from public.documents d left join public.documents parent on parent.id=d.parent_id and parent.project_id=d.project_id
      cross join needle n where d.project_id=p_project and strpos(lower(d.title),n.q)>0
    union all
    select 'build',b.id,b.name,concat_ws(' · ',b.version_label,b.branch,case when b.expired_at is not null then '만료' end),b.created_at
      from public.builds b,needle n where b.project_id=p_project and
      (strpos(lower(b.name),n.q)>0 or strpos(lower(b.branch),n.q)>0 or strpos(lower(b.version_label),n.q)>0)
    union all
    select 'channel',c.id,c.name,'채팅',c.updated_at from public.chat_channels c,needle n
      where c.project_id=p_project and c.archived_at is null and strpos(lower(c.name),n.q)>0
    union all
    select 'member',u.id,u.name,coalesce(array_to_string(u.job_roles,' · '),''),m.joined_at
      from public.project_members m join public.users u on u.id=m.user_id cross join needle n
      where m.project_id=p_project and u.deactivated_at is null and strpos(lower(u.name),n.q)>0
  ), numbered as (
    select *,row_number() over(partition by k order by stamp desc,id) seq from source where p_kind is null or k=p_kind
  )
  select k,id,title,detail from numbered where seq>p_offset and seq<=p_offset::bigint+6 and p_offset>=0 order by k,seq;
$$;
revoke all on function public.search_workspace(uuid,text,text,int) from public,anon;
grant execute on function public.search_workspace(uuid,text,text,int) to authenticated;
