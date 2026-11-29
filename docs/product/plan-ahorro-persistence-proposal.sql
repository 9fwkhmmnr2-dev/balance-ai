-- Propuesta de esquema para persistencia de Plan ahorro.
-- Documento de diseño: NO EJECUTAR en producción sin revisión y aprobación.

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

alter table public.plan_ahorro_workspaces enable row level security;
alter table public.plan_ahorro_baskets enable row level security;

create policy "Users read own Plan ahorro workspace"
on public.plan_ahorro_workspaces for select to authenticated
using ((select auth.uid()) = user_id);
create policy "Users insert own Plan ahorro workspace"
on public.plan_ahorro_workspaces for insert to authenticated
with check ((select auth.uid()) = user_id);
create policy "Users update own Plan ahorro workspace"
on public.plan_ahorro_workspaces for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy "Users delete own Plan ahorro workspace"
on public.plan_ahorro_workspaces for delete to authenticated
using ((select auth.uid()) = user_id);

create policy "Users read own Plan ahorro baskets"
on public.plan_ahorro_baskets for select to authenticated
using ((select auth.uid()) = user_id);
create policy "Users insert own Plan ahorro baskets"
on public.plan_ahorro_baskets for insert to authenticated
with check ((select auth.uid()) = user_id);
create policy "Users update own Plan ahorro baskets"
on public.plan_ahorro_baskets for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create policy "Users delete own Plan ahorro baskets"
on public.plan_ahorro_baskets for delete to authenticated
using ((select auth.uid()) = user_id);

-- Las tablas nuevas de public requieren exposición explícita al Data API.
grant select, insert, update, delete on public.plan_ahorro_workspaces to authenticated;
grant select, insert, update, delete on public.plan_ahorro_baskets to authenticated;

-- El límite de 2 canastas Free debe validarse en una operación server-side
-- atómica contra user_plan_subscriptions; no confiar únicamente en el cliente.
