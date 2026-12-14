alter table public.tasks add column qa_checks jsonb not null default '[]'::jsonb;

create function public.valid_qa_checks(items jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(items) <> 'array' then false else
    jsonb_array_length(items) <= 100 and not exists (
      select 1 from jsonb_array_elements(items) item
      where jsonb_typeof(item->'label') is distinct from 'string'
        or length(trim(item->>'label')) not between 1 and 200
        or jsonb_typeof(item->'done') is distinct from 'boolean'
    ) end;
$$;

alter table public.tasks add constraint tasks_qa_checks_valid check (public.valid_qa_checks(qa_checks));
