create index finance_organizer_business_movements_project_workspace_fk_idx
  on public.finance_organizer_business_movements (organizer_project_id, user_id, workspace_id);
create index finance_organizer_business_movements_client_workspace_fk_idx
  on public.finance_organizer_business_movements (organizer_client_id, user_id, workspace_id)
  where organizer_client_id is not null;
create index finance_organizer_business_movements_supplier_workspace_fk_idx
  on public.finance_organizer_business_movements (organizer_supplier_id, user_id, workspace_id)
  where organizer_supplier_id is not null;
create index finance_organizer_business_movements_workspace_user_fk_idx
  on public.finance_organizer_business_movements (workspace_id, user_id);
create index finance_organizer_suppliers_workspace_user_fk_idx
  on public.finance_organizer_suppliers (workspace_id, user_id);
