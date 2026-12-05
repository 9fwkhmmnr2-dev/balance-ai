create or replace function public.vera_agent_execute_batch(p_idempotency_key text,p_workspace_id uuid,p_actions jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 v_user_id uuid:=auth.uid(); v_action jsonb; v_result jsonb:='[]'::jsonb; v_id uuid; v_goal_id uuid;
 v_existing public.vera_agent_batch_executions%rowtype; v_now timestamptz:=now(); v_count integer:=0;
 v_module text; v_action_module text;
begin
 if v_user_id is null then raise exception 'Authentication required'; end if;
 if p_idempotency_key is null or char_length(p_idempotency_key)<32 or char_length(p_idempotency_key)>128 then raise exception 'Invalid idempotency key'; end if;
 if jsonb_typeof(p_actions)<>'array' or jsonb_array_length(p_actions)<2 or jsonb_array_length(p_actions)>20 then raise exception 'Batch must contain between 2 and 20 actions'; end if;
 if not exists(select 1 from public.finance_organizer_workspaces w where w.id=p_workspace_id and w.user_id=v_user_id and w.workspace_type='personal') then raise exception 'Personal workspace unavailable'; end if;
 insert into public.vera_agent_batch_executions(user_id,idempotency_key) values(v_user_id,p_idempotency_key) on conflict(user_id,idempotency_key) do nothing;
 if not found then
  select * into v_existing from public.vera_agent_batch_executions where user_id=v_user_id and idempotency_key=p_idempotency_key;
  if v_existing.result is not null then return v_existing.result; end if;
  raise exception 'Batch is already being processed';
 end if;
 for v_action in select value from jsonb_array_elements(p_actions) loop
  v_count:=v_count+1;
  v_action_module:=case when v_action->>'action'='movement.create' then 'movements' when v_action->>'action'='goal.create_with_contribution' then 'planning' when v_action->>'action' in ('organizer.task.create','organizer.task.update') then 'organizer' else 'unsupported' end;
  if v_module is null then v_module:=v_action_module; elsif v_module<>v_action_module then raise exception 'Batch actions must belong to one module'; end if;
  if v_action->>'action'='movement.create' then
   if coalesce(v_action->>'description','')='' or coalesce((v_action->>'amount')::numeric,0)<=0 or coalesce(v_action->>'type','') not in ('income','expense') or coalesce(v_action->>'currency','') not in ('ARS','USD','EUR') or coalesce(v_action->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(v_action->>'category','')='' then raise exception 'Invalid movement action at position %',v_count; end if;
   if exists(select 1 from public.movements m where m.user_id=v_user_id and m.workspace_id=p_workspace_id and m.description=v_action->>'description' and m.type=v_action->>'type' and m.amount=(v_action->>'amount')::numeric and m.currency=v_action->>'currency' and m.movement_date=(v_action->>'date')::date and m.created_at>=v_now-interval '15 minutes') then raise exception 'A movement in this batch appears to be already registered'; end if;
   insert into public.movements(user_id,workspace_id,description,type,amount,currency,category,movement_date,account_id,is_automatic) values(v_user_id,p_workspace_id,v_action->>'description',v_action->>'type',(v_action->>'amount')::numeric,v_action->>'currency',v_action->>'category',(v_action->>'date')::date,null,false) returning id into v_id;
   v_result:=v_result||jsonb_build_array(jsonb_build_object('action','movement.create','entityId',v_id));
  elsif v_action->>'action'='goal.create_with_contribution' then
   if coalesce(v_action->>'title','')='' or coalesce((v_action->>'targetAmount')::numeric,0)<=0 or coalesce((v_action->>'contributionAmount')::numeric,0)<=0 or coalesce(v_action->>'currency','') not in ('ARS','USD','EUR') or coalesce(v_action->>'currency','')<>coalesce(v_action->>'contributionCurrency','') or coalesce(v_action->>'contributionDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid goal action at position %',v_count; end if;
   insert into public.financial_goals(user_id,title,target_amount,currency,target_date,status) values(v_user_id,left(v_action->>'title',80),(v_action->>'targetAmount')::numeric,v_action->>'currency',nullif(v_action->>'targetDate','')::date,'active') returning id into v_goal_id;
   insert into public.financial_goal_movements(goal_id,user_id,type,amount,currency,goal_amount,exchange_rate,rate_source,rate_at,category,description,movement_date,status,source,verification_status) values(v_goal_id,v_user_id,'income',(v_action->>'contributionAmount')::numeric,v_action->>'contributionCurrency',(v_action->>'contributionAmount')::numeric,1,'same_currency',v_now,'Aporte','Aporte inicial registrado por VERA Agent',(v_action->>'contributionDate')::date,'posted','manual','not_required') returning id into v_id;
   v_result:=v_result||jsonb_build_array(jsonb_build_object('action','goal.create_with_contribution','entityId',v_goal_id,'contributionId',v_id));
  elsif v_action->>'action'='organizer.task.create' then
   if coalesce(v_action->>'title','')='' or char_length(v_action->>'title')>140 or coalesce(v_action->>'priority','normal') not in ('low','normal','high') or (v_action->>'dueDate' is not null and (v_action->>'dueDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') or not exists(select 1 from public.finance_organizer_workspaces w where w.id=(v_action->>'workspaceId')::uuid and w.user_id=v_user_id) then raise exception 'Invalid organizer task action at position %',v_count; end if;
   insert into public.finance_organizer_tasks(user_id,workspace_id,title,description,status,priority,due_date) values(v_user_id,(v_action->>'workspaceId')::uuid,left(v_action->>'title',140),nullif(v_action->>'description',''),'pending',coalesce(v_action->>'priority','normal'),nullif(v_action->>'dueDate','')::date) returning id into v_id;
   v_result:=v_result||jsonb_build_array(jsonb_build_object('action','organizer.task.create','entityId',v_id));
  elsif v_action->>'action'='organizer.task.update' then
   if coalesce(v_action->>'taskTitle','')='' or not (v_action ? 'status' or v_action ? 'dueDate' or v_action ? 'priority') or (v_action ? 'status' and coalesce(v_action->>'status','') not in ('pending','in_progress','completed','cancelled')) or (v_action ? 'priority' and coalesce(v_action->>'priority','') not in ('low','normal','high')) or (v_action ? 'dueDate' and v_action->>'dueDate' is not null and v_action->>'dueDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') or not exists(select 1 from public.finance_organizer_workspaces w where w.id=(v_action->>'workspaceId')::uuid and w.user_id=v_user_id) or not exists(select 1 from public.finance_organizer_tasks t where t.id=(v_action->>'taskId')::uuid and t.workspace_id=(v_action->>'workspaceId')::uuid and t.user_id=v_user_id) then raise exception 'Invalid organizer task update at position %',v_count; end if;
   update public.finance_organizer_tasks set status=case when v_action ? 'status' then v_action->>'status' else status end,completed_at=case when v_action ? 'status' then case when v_action->>'status'='completed' then v_now else null end else completed_at end,due_date=case when v_action ? 'dueDate' then nullif(v_action->>'dueDate','')::date else due_date end,priority=case when v_action ? 'priority' then v_action->>'priority' else priority end,updated_at=v_now where id=(v_action->>'taskId')::uuid and workspace_id=(v_action->>'workspaceId')::uuid and user_id=v_user_id returning id into v_id;
   if v_id is null then raise exception 'Organizer task not found at position %',v_count; end if;
   v_result:=v_result||jsonb_build_array(jsonb_build_object('action','organizer.task.update','entityId',v_id));
  else raise exception 'Unsupported action in atomic batch at position %',v_count;
  end if;
 end loop;
 update public.vera_agent_batch_executions set result=v_result where user_id=v_user_id and idempotency_key=p_idempotency_key;
 return v_result;
end; $$;
revoke all on function public.vera_agent_execute_batch(text,uuid,jsonb) from public,anon;
grant execute on function public.vera_agent_execute_batch(text,uuid,jsonb) to authenticated;