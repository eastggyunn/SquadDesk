-- ============================================================
-- Document ↔ Task links — 문서·회의 기능 2단계 (docs/design/docs-and-meetings.md)
--
-- 문서와 작업을 양방향으로 연결한다. 작업 서랍의 「연결된 문서」와
-- 문서 화면의 「연결된 작업」이 같은 행을 읽는다.
-- project_id는 RLS와 프로젝트 단위 조회를 위해 두고, 트리거가 양쪽과 같은지 확인한다.
-- ============================================================

create table public.document_task_links (
  document_id uuid not null references public.documents (id) on delete cascade,
  task_id     uuid not null references public.tasks (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  linked_by   uuid references public.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (document_id, task_id)
);

comment on table public.document_task_links is '문서 ↔ 작업 연결. 같은 프로젝트끼리만.';

create index document_task_links_project_idx on public.document_task_links (project_id);
create index document_task_links_task_idx on public.document_task_links (task_id);

-- 다른 프로젝트의 문서·작업을 잇지 못하게 막는다(RLS는 행 단위라 이 교차 검증을 못 한다).
create or replace function public.ensure_document_task_link_same_project()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.documents d where d.id = new.document_id and d.project_id = new.project_id)
     or not exists (select 1 from public.tasks t where t.id = new.task_id and t.project_id = new.project_id) then
    raise exception '문서와 작업의 프로젝트가 다릅니다.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger document_task_links_same_project
  before insert or update on public.document_task_links
  for each row execute function public.ensure_document_task_link_same_project();

-- ------------------------------------------------------------
-- RLS — 다른 업무 테이블(17번)과 같은 규칙. 연결은 고치지 않고 만들거나 지우기만 한다.
-- ------------------------------------------------------------

alter table public.document_task_links enable row level security;

create policy document_task_links_select_member on public.document_task_links
  for select to authenticated
  using (public.is_project_member(project_id));

create policy document_task_links_insert_member on public.document_task_links
  for insert to authenticated
  with check (public.is_project_writable(project_id) and linked_by = auth.uid());

create policy document_task_links_delete_member on public.document_task_links
  for delete to authenticated
  using (public.is_project_writable(project_id));
