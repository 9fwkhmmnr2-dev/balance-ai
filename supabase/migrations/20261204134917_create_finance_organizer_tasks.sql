create table if not exists public.finance_organizer_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  title text not null,
  description text,
  status text not null default 'pending',
  priority text not null default 'normal',
  due_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_tasks_title_check
    check (char_length(btrim(title)) between 1 and 140),
  constraint finance_organizer_tasks_description_check
    check (description is null or char_length(description) <= 1000),
  constraint finance_organizer_tasks_status_check
    check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
  constraint finance_organizer_tasks_priority_check
    check (priority in ('low', 'normal', 'high')),
  constraint finance_organizer_tasks_id_user_workspace_key
    unique (id, user_id, workspace_id),
  constraint finance_organizer_tasks_workspace_owner_fkey
    foreign key (workspace_id, user_id)
    references public.finance_organizer_workspaces (id, user_id)
    on delete cascade
);

create index if not exists finance_organizer_tasks_workspace_status_due_idx
  on public.finance_organizer_tasks (workspace_id, status, due_date, created_at desc);

create index if not exists finance_organizer_tasks_user_created_idx
  on public.finance_organizer_tasks (user_id, created_at desc);

alter table public.finance_organizer_tasks enable row level security;

create policy "Organizer tasks are viewable by owner"
  on public.finance_organizer_tasks for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Organizer tasks are insertable by owner"
  on public.finance_organizer_tasks for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.finance_organizer_workspaces w
      where w.id = workspace_id and w.user_id = (select auth.uid())
    )
  );

create policy "Organizer tasks are updatable by owner"
  on public.finance_organizer_tasks for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.finance_organizer_workspaces w
      where w.id = workspace_id and w.user_id = (select auth.uid())
    )
  );

create policy "Organizer tasks are deletable by owner"
  on public.finance_organizer_tasks for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.finance_organizer_tasks to authenticated;
