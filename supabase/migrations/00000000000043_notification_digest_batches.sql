create table public.notification_digest_batches (
  id uuid primary key default gen_random_uuid(),
  notification_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  lease_until timestamptz,
  attempted_at timestamptz,
  payload_hash text
);

alter table public.notification_digest_batches enable row level security;
revoke all on public.notification_digest_batches from public, anon, authenticated;
grant select, update on public.notification_digest_batches to service_role;

alter table public.notifications add column digest_batch_id uuid
  references public.notification_digest_batches (id) on delete set null;
create index notifications_digest_batch_idx on public.notifications (digest_batch_id)
  where digest_batch_id is not null;

create function public.claim_notification_digest_batch(p_ids uuid[])
returns setof public.notification_digest_batches
language plpgsql security definer set search_path = ''
as $$
declare
  batch_id uuid;
  claimed_ids uuid[];
begin
  perform pg_catalog.pg_advisory_xact_lock(43759041);
  insert into public.notification_digest_batches default values returning id into batch_id;

  with claimed as (
    update public.notifications n set digest_batch_id = batch_id
    where n.id in (select public.filter_pending_notification_digest_ids(p_ids))
      and n.digest_batch_id is null
    returning n.id
  ) select array_agg(id order by id) into claimed_ids from claimed;

  if claimed_ids is null then
    delete from public.notification_digest_batches where id = batch_id;
    return;
  end if;

  return query update public.notification_digest_batches b set notification_ids = claimed_ids
    where b.id = batch_id returning b.*;
end;
$$;

-- Complete a successful batch atomically. Any rows omitted at the final membership check become unclaimed.
create function public.finish_notification_digest_batch(p_id uuid, p_sent_ids uuid[], p_lease_until timestamptz)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.notification_digest_batches
    where id = p_id and lease_until = p_lease_until for update;
  if not found then return false; end if;

  update public.notifications set emailed_at = now()
    where digest_batch_id = p_id and id = any(p_sent_ids) and emailed_at is null;
  delete from public.notification_digest_batches where id = p_id;
  return true;
end;
$$;

revoke execute on function public.claim_notification_digest_batch(uuid[]) from public, anon, authenticated;
revoke execute on function public.finish_notification_digest_batch(uuid, uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.claim_notification_digest_batch(uuid[]) to service_role;
grant execute on function public.finish_notification_digest_batch(uuid, uuid[], timestamptz) to service_role;
