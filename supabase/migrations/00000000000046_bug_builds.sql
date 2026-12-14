alter table public.builds add unique (id, project_id);

alter table public.bugs
  add column found_build_id uuid,
  add column fixed_build_id uuid,
  add constraint bugs_found_build_project_fkey foreign key (found_build_id, project_id)
    references public.builds (id, project_id) on delete set null (found_build_id),
  add constraint bugs_fixed_build_project_fkey foreign key (fixed_build_id, project_id)
    references public.builds (id, project_id) on delete set null (fixed_build_id);

create index bugs_found_build_idx on public.bugs (found_build_id) where found_build_id is not null;
create index bugs_fixed_build_idx on public.bugs (fixed_build_id) where fixed_build_id is not null;
