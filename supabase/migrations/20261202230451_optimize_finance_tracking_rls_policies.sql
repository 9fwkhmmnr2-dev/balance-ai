-- Optimize per-user tracking RLS predicates.
alter policy "Users can view their own finance notifications"
  on public.finance_notifications
  using ((select auth.uid()) = user_id);

alter policy "Users can update their own finance notifications"
  on public.finance_notifications
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy "Users can view their own finance followups"
  on public.finance_followups
  using ((select auth.uid()) = user_id);

alter policy "Users can insert their own finance followups"
  on public.finance_followups
  with check ((select auth.uid()) = user_id);

alter policy "Users can update their own finance followups"
  on public.finance_followups
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy "Users can delete their own finance followups"
  on public.finance_followups
  using ((select auth.uid()) = user_id);
