create table if not exists public.plan_ahorro_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  household jsonb not null default '{}'::jsonb,
  preferences jsonb not null default '{}'::jsonb,
  shopping_list jsonb not null default '[]'::jsonb,
  budget_amount numeric(14,2),
  budget_currency text check (budget_currency is null or budget_currency ~ '^[A-Z]{3}$'),
  purchase_frequency text not null default 'Semanal',
  country_code text,
  region text,
  city text,
  postal_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.plan_ahorro_baskets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  items jsonb not null default '[]'::jsonb,
  total numeric(14,2) not null check (total >= 0),
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists plan_ahorro_baskets_user_created_idx on public.plan_ahorro_baskets(user_id, created_at desc);
alter table public.plan_ahorro_workspaces enable row level security;
alter table public.plan_ahorro_baskets enable row level security;
drop policy if exists "Users manage own Plan ahorro workspace" on public.plan_ahorro_workspaces;
create policy "Users manage own Plan ahorro workspace" on public.plan_ahorro_workspaces for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users manage own Plan ahorro baskets" on public.plan_ahorro_baskets;
create policy "Users manage own Plan ahorro baskets" on public.plan_ahorro_baskets for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.plan_ahorro_workspaces, public.plan_ahorro_baskets to authenticated;
