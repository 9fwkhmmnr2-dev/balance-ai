grant update on public.vera_agent_batch_executions to authenticated;
drop policy if exists "Users can update own VERA batch executions" on public.vera_agent_batch_executions;
create policy "Users can update own VERA batch executions"
  on public.vera_agent_batch_executions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
