-- ============================================================
-- 기간 미정 스프린트
--
-- 일정이 아직 정해지지 않은 마일스톤(예: M2~M6)을 임시 날짜 없이 만들 수 있게 한다.
-- 시작일·종료일은 둘 다 있거나 둘 다 없어야 한다(한쪽만 있는 반쪽 기간은 막는다).
-- 기존 sprints_date_range(end_date >= start_date)는 null이면 통과하므로 그대로 둔다.
-- 프론트엔드 Sprint.startDate/endDate(lib/types.ts)가 string | null로 바뀐 것에 대응.
-- ============================================================

alter table public.sprints
  alter column start_date drop not null,
  alter column end_date drop not null;

alter table public.sprints
  add constraint sprints_dates_both_or_neither
  check ((start_date is null) = (end_date is null));

comment on column public.sprints.start_date is '시작일. 기간 미정 스프린트는 null(end_date와 함께).';
comment on column public.sprints.end_date is '종료일. 기간 미정 스프린트는 null(start_date와 함께).';

-- ------------------------------------------------------------
-- 일정 일괄 이동 — 고른 스프린트와 그 뒤에 시작하는(같은 날 포함) 스프린트를 p_days일 민다.
-- p_with_tasks면 그 스프린트들에 속한 작업의 시작일·마감일도 같이 민다.
-- 한 트랜잭션이라 일부만 옮겨지는 일이 없고, 겹침을 피하려 역순으로 하나씩 고칠 필요도 없다.
-- security invoker — 호출한 사용자의 RLS(보관되지 않은 프로젝트의 멤버만 쓰기)가 그대로 적용된다.
-- ------------------------------------------------------------

create or replace function public.shift_sprints(p_from_sprint_id uuid, p_days integer, p_with_tasks boolean)
returns setof public.sprints
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_project_id uuid;
  v_from_start date;
begin
  select project_id, start_date into v_project_id, v_from_start
  from public.sprints
  where id = p_from_sprint_id;

  if v_from_start is null then
    raise exception '기간이 정해진 스프린트만 옮길 수 있습니다.' using errcode = '22023';
  end if;

  if p_with_tasks then
    update public.tasks t
    set start_date = t.start_date + p_days,
        due_date = t.due_date + p_days
    where t.sprint_id in (
      select s.id from public.sprints s
      where s.project_id = v_project_id and s.start_date >= v_from_start
    );
  end if;

  return query
    update public.sprints s
    set start_date = s.start_date + p_days,
        end_date = s.end_date + p_days
    where s.project_id = v_project_id and s.start_date >= v_from_start
    returning s.*;
end;
$$;

grant execute on function public.shift_sprints(uuid, integer, boolean) to authenticated;
