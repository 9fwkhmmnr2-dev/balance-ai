create table if not exists public.guided_tour_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  tour_key text not null check (char_length(tour_key) between 1 and 80),
  shown_at timestamptz not null default now(),
  primary key (user_id, tour_key)
);

alter table public.guided_tour_completions enable row level security;

grant select, insert on public.guided_tour_completions to authenticated;

drop policy if exists "Users can read their own guided tour completions" on public.guided_tour_completions;
create policy "Users can read their own guided tour completions"
  on public.guided_tour_completions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can record their own guided tour completions" on public.guided_tour_completions;
create policy "Users can record their own guided tour completions"
  on public.guided_tour_completions
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);
