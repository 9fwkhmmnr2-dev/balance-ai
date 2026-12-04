create table if not exists public.finance_organizer_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  title text not null,
  content text not null default '',
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_organizer_notes_title_check check (char_length(btrim(title)) between 1 and 140),
  constraint finance_organizer_notes_content_check check (char_length(content) <= 12000),
  constraint finance_organizer_notes_id_user_workspace_key unique (id, user_id, workspace_id),
  constraint finance_organizer_notes_workspace_owner_fkey foreign key (workspace_id, user_id)
    references public.finance_organizer_workspaces (id, user_id) on delete cascade
);
create index if not exists finance_organizer_notes_workspace_updated_idx on public.finance_organizer_notes (workspace_id, is_pinned desc, updated_at desc);
create index if not exists finance_organizer_notes_user_created_idx on public.finance_organizer_notes (user_id, created_at desc);
alter table public.finance_organizer_notes enable row level security;
create policy "Organizer notes are viewable by owner" on public.finance_organizer_notes for select to authenticated using ((select auth.uid()) = user_id);
create policy "Organizer notes are insertable by owner" on public.finance_organizer_notes for insert to authenticated with check ((select auth.uid()) = user_id and exists (select 1 from public.finance_organizer_workspaces w where w.id = workspace_id and w.user_id = (select auth.uid())));
create policy "Organizer notes are updatable by owner" on public.finance_organizer_notes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and exists (select 1 from public.finance_organizer_workspaces w where w.id = workspace_id and w.user_id = (select auth.uid())));
create policy "Organizer notes are deletable by owner" on public.finance_organizer_notes for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.finance_organizer_notes to authenticated;
alter table public.finance_organizer_tasks add column if not exists note_id uuid references public.finance_organizer_notes(id) on delete set null;
create index if not exists finance_organizer_tasks_note_id_idx on public.finance_organizer_tasks (note_id) where note_id is not null;