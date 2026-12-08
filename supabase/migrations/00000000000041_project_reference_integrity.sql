-- Check existing references before deploying. The constraints validate existing rows.
-- select t.id from public.tasks t join public.work_domains d on d.id = t.domain_id
-- where t.project_id <> d.project_id;
-- select b.id from public.bugs b join public.tasks t on t.id = b.task_id
-- where b.project_id <> t.project_id;
-- select s.id from public.asset_syncs s join public.asset_categories c on c.id = s.category_id
-- join public.attachments a on a.id = s.attachment_id where c.project_id <> a.project_id;

alter table public.work_domains add unique (id, project_id);
alter table public.tasks add unique (id, project_id);
alter table public.asset_categories add unique (id, project_id);
alter table public.attachments add unique (id, project_id);

alter table public.tasks
  drop constraint tasks_domain_id_fkey,
  add constraint tasks_domain_project_fkey foreign key (domain_id, project_id)
    references public.work_domains (id, project_id) on delete set null (domain_id);

alter table public.bugs
  drop constraint bugs_task_id_fkey,
  add constraint bugs_task_project_fkey foreign key (task_id, project_id)
    references public.tasks (id, project_id) on delete set null (task_id);

alter table public.asset_syncs add column project_id uuid;

update public.asset_syncs s set project_id = c.project_id
from public.asset_categories c where c.id = s.category_id;

alter table public.asset_syncs
  alter column project_id set not null,
  drop constraint asset_syncs_category_id_fkey,
  drop constraint asset_syncs_attachment_id_fkey,
  add constraint asset_syncs_category_project_fkey foreign key (category_id, project_id)
    references public.asset_categories (id, project_id) on delete cascade,
  add constraint asset_syncs_attachment_project_fkey foreign key (attachment_id, project_id)
    references public.attachments (id, project_id) on delete cascade;

create function public.set_asset_sync_project()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select project_id into new.project_id
  from public.asset_categories where id = new.category_id;
  return new;
end;
$$;

revoke execute on function public.set_asset_sync_project() from public, anon, authenticated;

create trigger set_asset_sync_project before insert on public.asset_syncs
  for each row execute function public.set_asset_sync_project();
