-- Finance Track: persistent notifications and VERA follow-ups.
-- Creates persistent notification and VERA follow-up storage with per-user RLS.

create table if not exists public.finance_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_type text not null,
  title text not null,
  body text not null default '',
  severity text not null default 'info'
    check (severity in ('info', 'attention', 'urgent')),
  status text not null default 'unread'
    check (status in ('unread', 'read', 'archived', 'dismissed')),
  source_module text,
  source_entity_type text,
  source_entity_id text,
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text,
  scheduled_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_notifications_title_nonempty check (length(btrim(title)) > 0),
  constraint finance_notifications_payload_object check (jsonb_typeof(payload) = 'object')
);

create index if not exists finance_notifications_user_status_created_idx
  on public.finance_notifications (user_id, status, created_at desc);
create index if not exists finance_notifications_scheduled_idx
  on public.finance_notifications (scheduled_at)
  where scheduled_at is not null;
create unique index if not exists finance_notifications_user_dedupe_idx
  on public.finance_notifications (user_id, dedupe_key)
  where dedupe_key is not null;

create table if not exists public.finance_followups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  followup_type text not null,
  title text not null,
  description text not null default '',
  source_module text,
  source_entity_type text,
  source_entity_id text,
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed', 'snoozed', 'dismissed')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high')),
  due_at timestamptz,
  next_check_at timestamptz,
  last_checked_at timestamptz,
  completed_at timestamptz,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_followups_title_nonempty check (length(btrim(title)) > 0),
  constraint finance_followups_payload_object check (jsonb_typeof(payload) = 'object')
);

create index if not exists finance_followups_user_status_due_idx
  on public.finance_followups (user_id, status, due_at asc);
create index if not exists finance_followups_next_check_idx
  on public.finance_followups (next_check_at)
  where next_check_at is not null;

create or replace function public.set_finance_tracking_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists finance_notifications_set_updated_at on public.finance_notifications;
create trigger finance_notifications_set_updated_at
  before update on public.finance_notifications
  for each row execute function public.set_finance_tracking_updated_at();

drop trigger if exists finance_followups_set_updated_at on public.finance_followups;
create trigger finance_followups_set_updated_at
  before update on public.finance_followups
  for each row execute function public.set_finance_tracking_updated_at();

alter table public.finance_notifications enable row level security;
alter table public.finance_followups enable row level security;

drop policy if exists "Users can view their own finance notifications" on public.finance_notifications;
create policy "Users can view their own finance notifications"
  on public.finance_notifications for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can update their own finance notifications" on public.finance_notifications;
create policy "Users can update their own finance notifications"
  on public.finance_notifications for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can view their own finance followups" on public.finance_followups;
create policy "Users can view their own finance followups"
  on public.finance_followups for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own finance followups" on public.finance_followups;
create policy "Users can insert their own finance followups"
  on public.finance_followups for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own finance followups" on public.finance_followups;
create policy "Users can update their own finance followups"
  on public.finance_followups for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own finance followups" on public.finance_followups;
create policy "Users can delete their own finance followups"
  on public.finance_followups for delete to authenticated
  using (auth.uid() = user_id);

revoke all privileges on table public.finance_notifications, public.finance_followups from anon;
revoke all privileges on table public.finance_notifications, public.finance_followups from authenticated;
grant select on public.finance_notifications to authenticated;
grant update (status, read_at, updated_at) on public.finance_notifications to authenticated;
grant select, insert, update, delete on public.finance_followups to authenticated;
revoke all on function public.set_finance_tracking_updated_at() from public, anon, authenticated;
