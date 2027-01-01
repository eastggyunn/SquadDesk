-- 같은 작업 첨부의 연속 게시와 응답이 유실된 동일 요청을 구분한다. 수동 이력 복원에는 적용하지 않는다.
create function public.publish_task_attachment(p_request uuid,p_category uuid,p_attachment uuid,p_label text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare project uuid; latest uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_category::text, 56));
  select project_id into project from public.asset_categories where id=p_category;
  if project is null or not public.is_project_writable(project) or not exists (
    select from public.attachments where id=p_attachment and project_id=project and target_type='task'
  ) then raise exception '게시할 파일과 분류를 확인해 주세요.' using errcode='42501'; end if;
  if exists(select from public.asset_syncs where id=p_request and category_id=p_category and attachment_id=p_attachment)
    then return false; end if;
  select attachment_id into latest from public.asset_syncs where category_id=p_category order by created_at desc,id desc limit 1;
  if latest=p_attachment then return false; end if;
  insert into public.asset_syncs(id,category_id,attachment_id,source_label)
    values (p_request,p_category,p_attachment,p_label);
  return true;
end;
$$;
revoke all on function public.publish_task_attachment(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.publish_task_attachment(uuid,uuid,uuid,text) to authenticated;
