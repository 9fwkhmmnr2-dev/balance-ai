create or replace function public.delete_finance_organizer_workspace(p_workspace_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_workspace_owner uuid;
  v_workspace_count integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select user_id into v_workspace_owner from public.finance_organizer_workspaces where id = p_workspace_id for update;
  if v_workspace_owner is distinct from v_user_id then raise exception 'Workspace not found or access denied'; end if;
  select count(*) into v_workspace_count from public.finance_organizer_workspaces where user_id = v_user_id;
  if v_workspace_count <= 1 then raise exception 'At least one organizer workspace must remain'; end if;

  delete from public.finance_organizer_business_movements where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_business_accounts where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_calendar_events where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.movements where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_budgets where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_recurring_rules where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_tasks where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_notes where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_projects where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_clients where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_suppliers where workspace_id = p_workspace_id and user_id = v_user_id;
  delete from public.finance_organizer_workspaces where id = p_workspace_id and user_id = v_user_id;
end;
$$;
revoke all on function public.delete_finance_organizer_workspace(uuid) from public;
grant execute on function public.delete_finance_organizer_workspace(uuid) to authenticated;