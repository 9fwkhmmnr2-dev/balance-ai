alter table public.financial_goals
  add column if not exists is_priority boolean not null default false;

create unique index if not exists financial_goals_one_priority_per_user_uidx
  on public.financial_goals (user_id)
  where is_priority = true;

create or replace function public.set_financial_goal_priority(
  p_goal_id uuid,
  p_is_priority boolean
) returns boolean
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  affected_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_is_priority then
    update public.financial_goals
    set is_priority = false, updated_at = now()
    where user_id = auth.uid() and is_priority = true;
  end if;

  update public.financial_goals
  set is_priority = p_is_priority, updated_at = now()
  where id = p_goal_id
    and user_id = auth.uid()
    and status = 'active';

  get diagnostics affected_rows = row_count;
  if affected_rows = 0 then
    raise exception 'Active financial goal not found';
  end if;

  return true;
end;
$function$;

revoke all on function public.set_financial_goal_priority(uuid, boolean) from public, anon;
grant execute on function public.set_financial_goal_priority(uuid, boolean) to authenticated;
