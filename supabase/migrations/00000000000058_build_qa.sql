-- 확정 목록과 판정은 분리한다. 원본 작업·버그를 삭제해도 확정 당시의 표시는 남긴다.
create table public.build_qa_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  build_id uuid not null,
  position integer not null check(position > 0),
  source_type text not null check(source_type in ('task','bug')),
  source_id uuid not null,
  title text not null,
  check_no integer not null,
  label text not null,
  relations text[] not null,
  previous_item uuid,
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid default auth.uid() references public.users(id) on delete set null,
  foreign key (build_id,project_id) references public.builds(id,project_id) on delete cascade,
  unique (build_id,position),
  unique (id,project_id)
);
create index build_qa_origin on public.build_qa_items(project_id,source_type,source_id);
create table public.build_qa_results (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  item_id uuid not null,
  revision integer not null check(revision > 0),
  verdict text not null check(verdict in ('pass','recur','hold')),
  reason text not null check(length(reason)<=500 and (verdict='pass' or reason ~ '[^[:space:]]')),
  reviewer uuid default auth.uid() references public.users(id) on delete set null,
  reviewed_at timestamptz not null default clock_timestamp(),
  foreign key (item_id,project_id) references public.build_qa_items(id,project_id) on delete cascade,
  unique(item_id,revision)
);
alter table public.build_qa_items enable row level security;
alter table public.build_qa_results enable row level security;
revoke all on public.build_qa_items, public.build_qa_results from public,anon,authenticated;
grant select on public.build_qa_items, public.build_qa_results to authenticated;
create policy qa_item_member on public.build_qa_items for select to authenticated using (public.is_project_member(project_id));
create policy qa_result_member on public.build_qa_results for select to authenticated using (public.is_project_member(project_id));

-- 빌드 목록의 최근 50개 제한과 무관하게 확정된 이전 빌드를 찾는다.
create function public.previous_qa_builds(p_project uuid,p_build uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'version_label',b.version_label)
    order by b.created_at desc,b.id),'[]'::jsonb)
  from public.builds b join public.builds target on target.id=p_build and target.project_id=b.project_id
  where b.project_id=p_project and b.id<>p_build and b.created_at<=target.created_at
    and exists (select from public.build_qa_items i where i.build_id=b.id and i.project_id=b.project_id);
$$;
revoke all on function public.previous_qa_builds(uuid,uuid) from public,anon;
grant execute on function public.previous_qa_builds(uuid,uuid) to authenticated;

-- 체크가 없는 작업도 한 번 검증한다. 같은 문구의 서로 다른 체크를 순번으로 구분한다.
create function public.preview_build_qa(p_project uuid,p_build uuid,p_previous uuid[] default '{}')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare output jsonb;
begin
  if not public.is_project_member(p_project) or not exists (
    select 1 from public.builds where id=p_build and project_id=p_project
  ) then raise insufficient_privilege; end if;
  if exists (
    select 1 from unnest(p_previous) x where not exists (
      select 1 from public.build_qa_items i join public.builds b on b.id=i.build_id
        join public.builds target on target.id=p_build
      where i.id=x and i.project_id=p_project and b.id<>p_build and b.created_at<=target.created_at
    )
  ) then raise insufficient_privilege; end if;
  with linked as (
    select t.id,t.title,t.qa_checks,
      array_remove(array[case when bool_or(l.task_id=t.id) then 'direct' end,
        case when bool_or(l.sprint_id=t.sprint_id) then 'sprint' end],null) relations
    from public.tasks t join public.build_links l on l.project_id=t.project_id and l.build_id=p_build
      and (l.task_id=t.id or l.sprint_id=t.sprint_id)
    where t.project_id=p_project group by t.id
  ), candidates as (
    select 'task'::text source_type,t.id source_id,t.title,coalesce(n,0)::int check_no,
      coalesce(c->>'label','') label,t.relations,null::uuid previous_item
    from linked t left join lateral jsonb_array_elements(t.qa_checks) with ordinality q(c,n) on true
    union all
    select 'bug',b.id,b.title,0,'',array_remove(array[case when b.found_build_id=p_build then 'found' end,
      case when b.fixed_build_id=p_build then 'fixed' end],null),null
    from public.bugs b where b.project_id=p_project and p_build in (b.found_build_id,b.fixed_build_id)
    union all
    select i.source_type,i.source_id,i.title,i.check_no,i.label,array['retest'],i.id
    from public.build_qa_items i where i.project_id=p_project and i.id=any(p_previous)
  ), merged as (
    select source_type,source_id,(array_agg(title order by previous_item nulls first))[1] title,check_no,label,
      array_agg(distinct r order by r) relations,min(previous_item::text)::uuid previous_item
    from candidates cross join lateral unnest(relations) r
    group by source_type,source_id,check_no,label
  ) select coalesce(jsonb_agg(to_jsonb(m) order by source_type,title,source_id,check_no,label),'[]') into output from merged m;
  return output;
end $$;

create function public.confirm_build_qa(p_project uuid,p_build uuid,p_previous uuid[],p_expected jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare snapshot jsonb;
begin
  perform 1 from public.projects p join public.project_members m on m.project_id=p.id
    where p.id=p_project and p.archived_at is null and m.user_id=auth.uid() for share of p,m;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.builds where id=p_build and project_id=p_project for update;
  if not found then raise insufficient_privilege; end if;
  if exists(select 1 from public.build_qa_items where build_id=p_build) then raise serialization_failure; end if;
  snapshot:=public.preview_build_qa(p_project,p_build,p_previous);
  if snapshot is distinct from p_expected then raise serialization_failure; end if;
  if jsonb_array_length(snapshot)=0 then raise invalid_parameter_value; end if;
  insert into public.build_qa_items(project_id,build_id,position,source_type,source_id,title,check_no,label,relations,previous_item)
  select p_project,p_build,n,value->>'source_type',(value->>'source_id')::uuid,value->>'title',
    (value->>'check_no')::int,value->>'label',array(select jsonb_array_elements_text(value->'relations')),
    (value->>'previous_item')::uuid from jsonb_array_elements(snapshot) with ordinality q(value,n);
end $$;

create function public.review_build_qa(p_project uuid,p_build uuid,p_item uuid,p_revision int,p_verdict text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare current_revision int;
begin
  perform 1 from public.projects p join public.project_members m on m.project_id=p.id
    where p.id=p_project and p.archived_at is null and m.user_id=auth.uid() for share of p,m;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.build_qa_items where project_id=p_project and build_id=p_build and id=p_item for update;
  if not found then raise insufficient_privilege; end if;
  select coalesce(max(revision),0) into current_revision from public.build_qa_results where item_id=p_item;
  if p_revision is distinct from current_revision then raise serialization_failure; end if;
  insert into public.build_qa_results(project_id,item_id,revision,verdict,reason)
    values(p_project,p_item,current_revision+1,p_verdict,btrim(p_reason));
end $$;

-- 이전 빌드의 판정은 이력에서만 표시하고 현재 빌드의 집계에 섞지 않는다.
create function public.read_build_qa(p_project uuid,p_build uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object(
    'assignee',coalesce(t.assignee_id,g.assignee_id),'severity',g.severity,'status',coalesce(t.status::text,g.status::text),
    'history',coalesce(h.history,'[]'::jsonb)) order by i.position),'[]')
  from public.build_qa_items i
  left join public.tasks t on i.source_type='task' and t.project_id=i.project_id and t.id=i.source_id
  left join public.bugs g on i.source_type='bug' and g.project_id=i.project_id and g.id=i.source_id
  left join lateral (
    select jsonb_agg(jsonb_build_object('revision',r.revision,'reason',r.reason,'verdict',r.verdict,
      'reviewed_at',r.reviewed_at,'reviewer',r.reviewer,'build_id',other.build_id,'version',b.version_label)
      order by (other.id=i.id) desc,r.reviewed_at desc,r.revision desc) history
    from public.build_qa_items other join public.build_qa_results r on r.item_id=other.id
      join public.builds b on b.id=other.build_id
    where other.project_id=i.project_id and other.source_type=i.source_type and other.source_id=i.source_id
      and (other.id=i.id or i.source_type='bug' or other.id=i.previous_item)
  ) h on true where i.project_id=p_project and i.build_id=p_build;
$$;
revoke all on function public.preview_build_qa(uuid,uuid,uuid[]),public.confirm_build_qa(uuid,uuid,uuid[],jsonb),
  public.review_build_qa(uuid,uuid,uuid,int,text,text),public.read_build_qa(uuid,uuid) from public,anon;
grant execute on function public.preview_build_qa(uuid,uuid,uuid[]),public.confirm_build_qa(uuid,uuid,uuid[],jsonb),
  public.review_build_qa(uuid,uuid,uuid,int,text,text),public.read_build_qa(uuid,uuid) to authenticated;
