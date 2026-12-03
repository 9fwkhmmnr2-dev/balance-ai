create table if not exists public.finance_organizer_clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text,
  phone text,
  notes text,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_clients_name_check
    check (char_length(btrim(name)) between 1 and 120),
  constraint finance_organizer_clients_status_check
    check (status in ('active', 'archived')),
  constraint finance_organizer_clients_id_user_id_key
    unique (id, user_id)
);

create index if not exists finance_organizer_clients_user_status_idx
  on public.finance_organizer_clients (user_id, status, name);

alter table public.finance_organizer_clients enable row level security;

create policy "Clients are viewable by owner"
  on public.finance_organizer_clients for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Clients are insertable by owner"
  on public.finance_organizer_clients for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Clients are updatable by owner"
  on public.finance_organizer_clients for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Clients are deletable by owner"
  on public.finance_organizer_clients for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_clients to authenticated;

create table if not exists public.finance_organizer_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid,
  title text not null,
  description text,
  status text not null default 'active',
  currency text not null default 'ARS',
  agreed_amount numeric,
  start_date date,
  end_date date,
  payment_due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_projects_title_check
    check (char_length(btrim(title)) between 1 and 140),
  constraint finance_organizer_projects_status_check
    check (status in ('active', 'completed', 'paused', 'cancelled')),
  constraint finance_organizer_projects_currency_check
    check (currency ~ '^[A-Z]{3}$'),
  constraint finance_organizer_projects_agreed_amount_check
    check (agreed_amount is null or agreed_amount >= 0),
  constraint finance_organizer_projects_id_user_id_key
    unique (id, user_id),
  constraint finance_organizer_projects_client_owner_fkey
    foreign key (client_id, user_id)
    references public.finance_organizer_clients (id, user_id)
);

create index if not exists finance_organizer_projects_user_status_idx
  on public.finance_organizer_projects (user_id, status, payment_due_date);

alter table public.finance_organizer_projects enable row level security;

create policy "Projects are viewable by owner"
  on public.finance_organizer_projects for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Projects are insertable by owner"
  on public.finance_organizer_projects for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Projects are updatable by owner"
  on public.finance_organizer_projects for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Projects are deletable by owner"
  on public.finance_organizer_projects for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_projects to authenticated;
