create table public.finance_organizer_business_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  organizer_project_id uuid not null,
  type text not null check (type in ('income', 'expense')),
  description text not null,
  amount numeric(18,2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  movement_date date not null,
  category text not null default 'Trabajo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_business_movements_id_user_workspace_unique
    unique (id, user_id, workspace_id),
  constraint finance_organizer_business_movements_workspace_user_fk
    foreign key (workspace_id, user_id)
    references public.finance_organizer_workspaces (id, user_id)
    on delete restrict,
  constraint finance_organizer_business_movements_project_workspace_fk
    foreign key (organizer_project_id, user_id, workspace_id)
    references public.finance_organizer_projects (id, user_id, workspace_id)
    on delete restrict
);

create index finance_organizer_business_movements_workspace_date_idx
  on public.finance_organizer_business_movements (user_id, workspace_id, movement_date desc);
create index finance_organizer_business_movements_project_date_idx
  on public.finance_organizer_business_movements (organizer_project_id, movement_date desc);

alter table public.finance_organizer_business_movements enable row level security;

create policy "Business movements are viewable by owner"
  on public.finance_organizer_business_movements for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Business movements are insertable by owner"
  on public.finance_organizer_business_movements for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Business movements are updatable by owner"
  on public.finance_organizer_business_movements for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Business movements are deletable by owner"
  on public.finance_organizer_business_movements for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_business_movements to authenticated;
