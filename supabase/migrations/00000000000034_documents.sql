-- ============================================================
-- Documents (문서) — 문서·회의 기능 1단계 (docs/design/docs-and-meetings.md)
--
-- 프로젝트별 마크다운 문서. parent_id로 트리를 만들고(최대 3단계),
-- kind는 만든 템플릿(빈 문서·결정 기록·플레이테스트·회고·회의록)을 기록한다.
-- 프론트엔드 ProjectDocument(lib/types.ts)에 대응.
-- ============================================================

create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  -- 부모를 지우면 하위 문서는 최상위로 올라온다(내용은 남는다).
  parent_id   uuid references public.documents (id) on delete set null,
  kind        text not null default 'page'
              check (kind in ('page', 'decision', 'playtest', 'retro', 'meeting')),
  title       text not null check (length(btrim(title)) between 1 and 200),
  body        text not null default '',
  author_id   uuid references public.users (id) on delete set null,
  -- kind = 'meeting'일 때 회의 일시(4단계에서 화면에 쓴다).
  meeting_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.documents is '문서 — 프로젝트 안의 마크다운 페이지. parent_id로 최대 3단계 트리.';

create index documents_project_idx on public.documents (project_id, title);
create index documents_parent_idx on public.documents (parent_id);

create trigger set_updated_at before update on public.documents
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- 트리 검증 — 같은 프로젝트의 문서만 부모로, 순환 금지, 깊이 3단계까지.
-- RLS는 행 단위라 이런 교차 검증을 못 하므로 트리거로 막는다.
-- ------------------------------------------------------------

create or replace function public.ensure_document_tree()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_cursor uuid := new.parent_id;
  v_depth  int := 1;   -- new 자신
  v_parent public.documents%rowtype;
  v_subtree int := 0;  -- new 아래로 내려가는 가장 깊은 단계 수
begin
  if new.parent_id is null then
    return new;
  end if;

  while v_cursor is not null loop
    if v_cursor = new.id then
      raise exception '문서를 자기 하위 문서 아래로 옮길 수 없습니다.' using errcode = '23514';
    end if;
    select * into v_parent from public.documents where id = v_cursor;
    if not found or v_parent.project_id <> new.project_id then
      raise exception '상위 문서가 다른 프로젝트에 있습니다.' using errcode = '23514';
    end if;
    v_depth := v_depth + 1;
    v_cursor := v_parent.parent_id;
  end loop;

  -- 옮기는 문서가 이미 하위 문서를 갖고 있으면 그 깊이도 더한다.
  if tg_op = 'UPDATE' then
    with recursive sub as (
      select id, 0 as lvl from public.documents where id = new.id
      union all
      select d.id, sub.lvl + 1 from public.documents d join sub on d.parent_id = sub.id
      where sub.lvl < 5
    )
    select coalesce(max(lvl), 0) into v_subtree from sub;
  end if;

  if v_depth + v_subtree > 3 then
    raise exception '문서는 3단계까지만 넣을 수 있습니다.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger documents_tree_check
  before insert or update of parent_id, project_id on public.documents
  for each row execute function public.ensure_document_tree();

-- ------------------------------------------------------------
-- RLS — 다른 업무 테이블(17번)과 같은 규칙:
-- 읽기는 프로젝트 멤버, 쓰기는 보관되지 않은 프로젝트의 멤버.
-- ------------------------------------------------------------

alter table public.documents enable row level security;

create policy documents_select_member on public.documents
  for select to authenticated
  using (public.is_project_member(project_id));

create policy documents_insert_member on public.documents
  for insert to authenticated
  with check (public.is_project_writable(project_id) and author_id = auth.uid());

create policy documents_update_member on public.documents
  for update to authenticated
  using (public.is_project_writable(project_id))
  with check (public.is_project_writable(project_id));

create policy documents_delete_member on public.documents
  for delete to authenticated
  using (public.is_project_writable(project_id));
