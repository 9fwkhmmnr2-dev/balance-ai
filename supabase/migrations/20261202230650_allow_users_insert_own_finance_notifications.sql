grant insert on table public.finance_notifications to authenticated;

create policy "Users can insert their own finance notifications"
on public.finance_notifications
for insert
to authenticated
with check ((select auth.uid()) = user_id);
