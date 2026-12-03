-- Per-user communication preferences for FINANCE.TRACK notifications.
create table if not exists public.finance_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  phone_enabled boolean not null default false,
  phone_number text,
  phone_channel text not null default 'whatsapp' check (phone_channel in ('sms', 'whatsapp')),
  delivery_frequency text not null default 'immediate' check (delivery_frequency in ('immediate', 'daily', 'weekly')),
  module_preferences jsonb not null default '{"objectives":true,"accounts":true,"movements":true,"savings":true,"operations":true,"algorithm":true,"system":true}'::jsonb,
  email_consent_at timestamptz,
  phone_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_notification_preferences_modules_object check (jsonb_typeof(module_preferences) = 'object'),
  constraint finance_notification_preferences_phone_format check (phone_number is null or phone_number ~ '^[+][1-9][0-9]{7,14}$')
);

create or replace function public.set_finance_notification_preferences_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;

drop trigger if exists finance_notification_preferences_set_updated_at on public.finance_notification_preferences;
create trigger finance_notification_preferences_set_updated_at before update on public.finance_notification_preferences
for each row execute function public.set_finance_notification_preferences_updated_at();

alter table public.finance_notification_preferences enable row level security;
drop policy if exists "Users can view their own notification preferences" on public.finance_notification_preferences;
create policy "Users can view their own notification preferences" on public.finance_notification_preferences for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can insert their own notification preferences" on public.finance_notification_preferences;
create policy "Users can insert their own notification preferences" on public.finance_notification_preferences for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own notification preferences" on public.finance_notification_preferences;
create policy "Users can update their own notification preferences" on public.finance_notification_preferences for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.finance_notification_preferences from anon;
grant select, insert, update on public.finance_notification_preferences to authenticated;
revoke all on function public.set_finance_notification_preferences_updated_at() from public, anon, authenticated;
