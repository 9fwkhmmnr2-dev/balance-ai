create or replace function public.finance_organizer_enforce_free_limits()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  subscription_plan text;
  subscription_status text;
  subscription_expires_at timestamptz;
  has_plus boolean := false;
  current_count integer := 0;
  matching_budget_count integer := 0;
begin
  select plan, status, expires_at
    into subscription_plan, subscription_status, subscription_expires_at
  from public.user_plan_subscriptions
  where user_id = new.user_id;

  has_plus := subscription_plan = 'premium'
    and (
      subscription_status = 'active'
      or (subscription_status = 'cancelled' and subscription_expires_at is not null and subscription_expires_at > now())
    )
    and (subscription_expires_at is null or subscription_expires_at > now());

  if has_plus then
    return new;
  end if;

  if tg_table_name = 'finance_organizer_workspaces' then
    if new.workspace_type = 'business' then
      select count(*) into current_count
      from public.finance_organizer_workspaces
      where user_id = new.user_id and workspace_type = 'business' and id <> new.id;
      if current_count >= 1 then
        raise exception 'ORGANIZER_FREE_LIMIT: business_workspaces';
      end if;
    end if;
  elsif tg_table_name = 'finance_organizer_clients' then
    select count(*) into current_count
    from public.finance_organizer_clients
    where user_id = new.user_id and workspace_id = new.workspace_id and status = 'active' and id <> new.id;
    if current_count >= 5 and new.status = 'active' then
      raise exception 'ORGANIZER_FREE_LIMIT: active_clients';
    end if;
  elsif tg_table_name = 'finance_organizer_projects' then
    select count(*) into current_count
    from public.finance_organizer_projects
    where user_id = new.user_id and workspace_id = new.workspace_id and status = 'active' and id <> new.id;
    if current_count >= 3 and new.status = 'active' then
      raise exception 'ORGANIZER_FREE_LIMIT: active_projects';
    end if;
  elsif tg_table_name = 'finance_organizer_budgets' then
    select count(*) into matching_budget_count
    from public.finance_organizer_budgets
    where user_id = new.user_id and workspace_id = new.workspace_id
      and month_start = new.month_start and category = new.category and currency = new.currency;
    if matching_budget_count = 0 then
      select count(*) into current_count
      from public.finance_organizer_budgets
      where user_id = new.user_id and workspace_id = new.workspace_id and month_start = new.month_start;
      if current_count >= 3 then
        raise exception 'ORGANIZER_FREE_LIMIT: monthly_budgets';
      end if;
    end if;
  elsif tg_table_name = 'finance_organizer_recurring_rules' then
    select count(*) into current_count
    from public.finance_organizer_recurring_rules
    where user_id = new.user_id and workspace_id = new.workspace_id and is_active = true and id <> new.id;
    if current_count >= 3 and new.is_active then
      raise exception 'ORGANIZER_FREE_LIMIT: active_recurring_rules';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists finance_organizer_workspaces_free_limit on public.finance_organizer_workspaces;
create trigger finance_organizer_workspaces_free_limit
  before insert or update of workspace_type on public.finance_organizer_workspaces
  for each row execute function public.finance_organizer_enforce_free_limits();

drop trigger if exists finance_organizer_clients_free_limit on public.finance_organizer_clients;
create trigger finance_organizer_clients_free_limit
  before insert or update of status, workspace_id on public.finance_organizer_clients
  for each row execute function public.finance_organizer_enforce_free_limits();

drop trigger if exists finance_organizer_projects_free_limit on public.finance_organizer_projects;
create trigger finance_organizer_projects_free_limit
  before insert or update of status, workspace_id on public.finance_organizer_projects
  for each row execute function public.finance_organizer_enforce_free_limits();

drop trigger if exists finance_organizer_budgets_free_limit on public.finance_organizer_budgets;
create trigger finance_organizer_budgets_free_limit
  before insert or update of workspace_id, month_start, category, currency on public.finance_organizer_budgets
  for each row execute function public.finance_organizer_enforce_free_limits();

drop trigger if exists finance_organizer_recurring_free_limit on public.finance_organizer_recurring_rules;
create trigger finance_organizer_recurring_free_limit
  before insert or update of is_active, workspace_id on public.finance_organizer_recurring_rules
  for each row execute function public.finance_organizer_enforce_free_limits();
