create or replace function public.finance_organizer_require_business_workspace()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  target_workspace_type text;
begin
  select workspace_type into target_workspace_type
  from public.finance_organizer_workspaces
  where id = new.workspace_id and user_id = new.user_id;

  if target_workspace_type is distinct from 'business' then
    raise exception 'ORGANIZER_BUSINESS_WORKSPACE_REQUIRED';
  end if;

  return new;
end;
$$;

create trigger finance_organizer_suppliers_business_workspace
  before insert or update of workspace_id, user_id
  on public.finance_organizer_suppliers
  for each row execute function public.finance_organizer_require_business_workspace();

create trigger finance_organizer_business_movements_business_workspace
  before insert or update of workspace_id, user_id
  on public.finance_organizer_business_movements
  for each row execute function public.finance_organizer_require_business_workspace();
