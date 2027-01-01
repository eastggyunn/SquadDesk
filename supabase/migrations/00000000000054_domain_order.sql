-- 영역 추가·삭제와 같은 프로젝트의 정렬을 직렬화한다.
create function public.reorder_work_domains(p_project uuid, p_ids uuid[], p_versions timestamptz[])
returns setof public.work_domains
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_project_writable(p_project) then
    raise exception '프로젝트를 수정할 수 없습니다.' using errcode='42501';
  end if;
  perform 1 from public.projects where id=p_project and archived_at is null for update;
  if not found then raise exception '프로젝트 상태가 변경되었습니다.'; end if;
  perform 1 from public.project_members where project_id=p_project and user_id=auth.uid() for key share;
  if not found then raise exception '프로젝트 권한이 변경되었습니다.'; end if;
  perform 1 from public.work_domains where project_id=p_project order by id for update;
  get diagnostics n = row_count;
  if n=0 or cardinality(p_ids) is distinct from n or cardinality(p_versions) is distinct from n
    or (select count(distinct id) from unnest(p_ids) id) <> n
    or (select count(*) from unnest(p_ids,p_versions) v(id,stamp)
      join public.work_domains d on d.id=v.id and d.project_id=p_project and d.updated_at=v.stamp) <> n then
    raise exception '업무 영역이 변경되었습니다. 목록을 확인한 뒤 다시 정렬해 주세요.' using errcode='40001';
  end if;
  update public.work_domains d set sort_order = v.position - 1
    from unnest(p_ids) with ordinality v(id,position)
    where d.project_id=p_project and d.id=v.id;
  return query select * from public.work_domains where project_id=p_project order by sort_order,id;
end;
$$;
revoke all on function public.reorder_work_domains(uuid,uuid[],timestamptz[]) from public, anon;
grant execute on function public.reorder_work_domains(uuid,uuid[],timestamptz[]) to authenticated;
revoke update on public.work_domains from authenticated;
grant update(label) on public.work_domains to authenticated;
