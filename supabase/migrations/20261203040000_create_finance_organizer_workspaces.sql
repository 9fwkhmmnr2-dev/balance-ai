create table if not exists public.finance_organizer_workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  workspace_type text not null check (workspace_type in ('personal', 'business')),
  business_profile text,
  description text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_workspace_profile_check check (
    (workspace_type = 'personal' and business_profile is null)
    or (workspace_type = 'business' and business_profile in ('freelancer', 'venture', 'company'))
  ),
  constraint finance_organizer_workspace_id_user_unique unique (id, user_id)
);

create unique index if not exists finance_organizer_one_personal_workspace_uidx
  on public.finance_organizer_workspaces (user_id)
  where workspace_type = 'personal';

create index if not exists finance_organizer_workspaces_user_idx
  on public.finance_organizer_workspaces (user_id, created_at);

alter table public.finance_organizer_workspaces enable row level security;

create policy "Users can read their organizer workspaces"
  on public.finance_organizer_workspaces for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their organizer workspaces"
  on public.finance_organizer_workspaces for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their organizer workspaces"
  on public.finance_organizer_workspaces for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.finance_organizer_workspaces to authenticated;

-- Create a Personal workspace for existing FINANCE.TRACK users before assigning their data.
insert into public.finance_organizer_workspaces (user_id, name, workspace_type, is_default)
select distinct users.user_id, 'Personal', 'personal', true
from (
  select user_id from public.financial_profiles
  union select user_id from public.movements
  union select user_id from public.finance_organizer_preferences
  union select user_id from public.finance_organizer_calendar_events
  union select user_id from public.finance_organizer_budgets
  union select user_id from public.finance_organizer_clients
  union select user_id from public.finance_organizer_projects
  union select user_id from public.finance_organizer_recurring_rules
) as users
on conflict (user_id) where workspace_type = 'personal' do nothing;

alter table public.finance_organizer_preferences
  add column if not exists active_workspace_id uuid;

alter table public.finance_organizer_calendar_events
  add column if not exists workspace_id uuid;

alter table public.finance_organizer_budgets
  add column if not exists workspace_id uuid;

alter table public.finance_organizer_clients
  add column if not exists workspace_id uuid;

alter table public.finance_organizer_projects
  add column if not exists workspace_id uuid;

alter table public.finance_organizer_recurring_rules
  add column if not exists workspace_id uuid;

alter table public.movements
  add column if not exists workspace_id uuid;

update public.finance_organizer_preferences p
set active_workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = p.user_id and w.workspace_type = 'personal'
  and p.active_workspace_id is null;

update public.finance_organizer_calendar_events t
set workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = t.user_id and w.workspace_type = 'personal'
  and t.workspace_id is null;

update public.finance_organizer_budgets t
set workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = t.user_id and w.workspace_type = 'personal'
  and t.workspace_id is null;

update public.finance_organizer_clients t
set workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = t.user_id and w.workspace_type = 'personal'
  and t.workspace_id is null;

update public.finance_organizer_projects t
set workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = t.user_id and w.workspace_type = 'personal'
  and t.workspace_id is null;

update public.finance_organizer_recurring_rules t
set workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = t.user_id and w.workspace_type = 'personal'
  and t.workspace_id is null;

update public.movements t
set workspace_id = w.id
from public.finance_organizer_workspaces w
where w.user_id = t.user_id and w.workspace_type = 'personal'
  and t.workspace_id is null;

alter table public.finance_organizer_calendar_events alter column workspace_id set not null;
alter table public.finance_organizer_budgets alter column workspace_id set not null;
alter table public.finance_organizer_clients alter column workspace_id set not null;
alter table public.finance_organizer_projects alter column workspace_id set not null;
alter table public.finance_organizer_recurring_rules alter column workspace_id set not null;
alter table public.movements alter column workspace_id set not null;

alter table public.finance_organizer_preferences
  add constraint finance_organizer_preferences_active_workspace_fk
  foreign key (active_workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete set null (active_workspace_id);

alter table public.finance_organizer_calendar_events
  add constraint finance_organizer_calendar_workspace_user_fk
  foreign key (workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete restrict;

alter table public.finance_organizer_budgets
  add constraint finance_organizer_budgets_workspace_user_fk
  foreign key (workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete restrict;

alter table public.finance_organizer_clients
  add constraint finance_organizer_clients_workspace_user_fk
  foreign key (workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete restrict;

alter table public.finance_organizer_projects
  add constraint finance_organizer_projects_workspace_user_fk
  foreign key (workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete restrict;

alter table public.finance_organizer_projects
  add constraint finance_organizer_projects_id_user_workspace_unique
  unique (id, user_id, workspace_id);

alter table public.finance_organizer_recurring_rules
  add constraint finance_organizer_recurring_workspace_user_fk
  foreign key (workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete restrict;

alter table public.movements
  add constraint movements_workspace_user_fk
  foreign key (workspace_id, user_id)
  references public.finance_organizer_workspaces (id, user_id)
  on delete restrict;

alter table public.movements
  add constraint movements_organizer_project_workspace_fk
  foreign key (organizer_project_id, user_id, workspace_id)
  references public.finance_organizer_projects (id, user_id, workspace_id)
  on delete set null (organizer_project_id);

alter table public.finance_organizer_budgets
  drop constraint if exists finance_organizer_budgets_user_id_month_start_category_currency_key;

alter table public.finance_organizer_budgets
  add constraint finance_organizer_budgets_scope_unique
  unique (user_id, workspace_id, month_start, category, currency);

create index if not exists finance_organizer_calendar_workspace_date_idx
  on public.finance_organizer_calendar_events (user_id, workspace_id, due_date);
create index if not exists finance_organizer_budgets_workspace_month_idx
  on public.finance_organizer_budgets (user_id, workspace_id, month_start);
create index if not exists finance_organizer_clients_workspace_idx
  on public.finance_organizer_clients (user_id, workspace_id, status);
create index if not exists finance_organizer_projects_workspace_idx
  on public.finance_organizer_projects (user_id, workspace_id, status);
create index if not exists finance_organizer_recurring_workspace_idx
  on public.finance_organizer_recurring_rules (user_id, workspace_id, is_active, next_due_date);
create index if not exists movements_workspace_date_idx
  on public.movements (user_id, workspace_id, movement_date);

-- Rows created by older app flows without an explicit workspace stay in Personal.
create or replace function public.finance_organizer_assign_personal_workspace()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.workspace_id is null then
    insert into public.finance_organizer_workspaces (user_id, name, workspace_type, is_default)
    values (new.user_id, 'Personal', 'personal', true)
    on conflict (user_id) where workspace_type = 'personal' do nothing;

    select id into new.workspace_id
    from public.finance_organizer_workspaces
    where user_id = new.user_id and workspace_type = 'personal'
    limit 1;
  end if;
  return new;
end;
$$;

create trigger finance_organizer_calendar_default_workspace
  before insert on public.finance_organizer_calendar_events
  for each row execute function public.finance_organizer_assign_personal_workspace();
create trigger finance_organizer_budgets_default_workspace
  before insert on public.finance_organizer_budgets
  for each row execute function public.finance_organizer_assign_personal_workspace();
create trigger finance_organizer_clients_default_workspace
  before insert on public.finance_organizer_clients
  for each row execute function public.finance_organizer_assign_personal_workspace();
create trigger finance_organizer_projects_default_workspace
  before insert on public.finance_organizer_projects
  for each row execute function public.finance_organizer_assign_personal_workspace();
create trigger finance_organizer_recurring_default_workspace
  before insert on public.finance_organizer_recurring_rules
  for each row execute function public.finance_organizer_assign_personal_workspace();
create trigger movements_default_workspace
  before insert on public.movements
  for each row execute function public.finance_organizer_assign_personal_workspace();
