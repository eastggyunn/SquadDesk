-- 기존 위반 건수만 출력하고 원본을 임의로 고치지 않는다. 해당 필드를 저장할 때 검증한다.
do $$
declare bad_tasks int; bad_bugs int; bad_assignments int;
begin
  select count(*) into bad_tasks from public.tasks where title !~ '[^[:space:]　]' or start_date > due_date;
  select count(*) into bad_bugs from public.bugs where title !~ '[^[:space:]　]'
    or location !~ '[^[:space:]　]' or coalesce(reproduction_steps,'') !~ '[^[:space:]　]';
  select count(*) into bad_assignments from public.bugs b where b.assignee_id is not null
    and not exists(select from public.project_members m where m.project_id=b.project_id and m.user_id=b.assignee_id);
  raise notice 'Existing invalid tasks %, bugs %, bug assignees %', bad_tasks,bad_bugs,bad_assignments;
end $$;

create function public.validate_work_fields() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.title !~ '[^[:space:]　]' then raise exception '제목을 입력해 주세요.' using errcode='23514'; end if;
  if tg_table_name='tasks' then
    if new.start_date > new.due_date then raise exception '마감일을 확인해 주세요.' using errcode='23514'; end if;
  elsif new.location !~ '[^[:space:]　]' or coalesce(new.reproduction_steps,'') !~ '[^[:space:]　]' then
    raise exception '발생 위치와 재현 단계를 입력해 주세요.' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.validate_work_fields() from public, anon, authenticated;
create trigger validate_task_input before insert or update of title,start_date,due_date on public.tasks
for each row execute function public.validate_work_fields();
create trigger validate_bug_input before insert or update of title,location,reproduction_steps on public.bugs
for each row execute function public.validate_work_fields();

alter table public.bugs add constraint bugs_project_assignee_fk
  foreign key (project_id,assignee_id) references public.project_members(project_id,user_id)
  on delete set null (assignee_id) not valid;
revoke update on public.bugs from authenticated;
grant update(title,location,reproduction_steps,console_log,severity,status,task_id,found_build_id,fixed_build_id,assignee_id)
  on public.bugs to authenticated;
