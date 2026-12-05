-- VERA Agent: atomic mixed-action batches with idempotent approval.
create table if not exists public.vera_agent_batch_executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 32 and 128),
  result jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

alter table public.vera_agent_batch_executions enable row level security;
drop policy if exists "Users can read own VERA batch executions" on public.vera_agent_batch_executions;
create policy "Users can read own VERA batch executions"
  on public.vera_agent_batch_executions for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users can create own VERA batch executions" on public.vera_agent_batch_executions;
create policy "Users can create own VERA batch executions"
  on public.vera_agent_batch_executions for insert to authenticated
  with check ((select auth.uid()) = user_id);
grant select, insert on public.vera_agent_batch_executions to authenticated;
revoke all on public.vera_agent_batch_executions from anon;

create or replace function public.vera_agent_execute_batch(
  p_idempotency_key text,
  p_workspace_id uuid,
  p_actions jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_action jsonb;
  v_result jsonb := '[]'::jsonb;
  v_id uuid;
  v_goal_id uuid;
  v_existing public.vera_agent_batch_executions%rowtype;
  v_now timestamptz := now();
  v_count integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 32 or char_length(p_idempotency_key) > 128 then
    raise exception 'Invalid idempotency key';
  end if;
  if jsonb_typeof(p_actions) <> 'array' or jsonb_array_length(p_actions) < 2 or jsonb_array_length(p_actions) > 20 then
    raise exception 'Batch must contain between 2 and 20 actions';
  end if;
  if not exists (
    select 1 from public.finance_organizer_workspaces w
    where w.id = p_workspace_id and w.user_id = v_user_id and w.workspace_type = 'personal'
  ) then raise exception 'Personal workspace unavailable'; end if;

  insert into public.vera_agent_batch_executions(user_id, idempotency_key)
  values (v_user_id, p_idempotency_key)
  on conflict (user_id, idempotency_key) do nothing;

  if not found then
    select * into v_existing from public.vera_agent_batch_executions
    where user_id = v_user_id and idempotency_key = p_idempotency_key;
    if v_existing.result is not null then return v_existing.result; end if;
    raise exception 'Batch is already being processed';
  end if;

  for v_action in select value from jsonb_array_elements(p_actions)
  loop
    v_count := v_count + 1;
    if v_action->>'action' = 'movement.create' then
      if coalesce(v_action->>'description','') = ''
        or coalesce((v_action->>'amount')::numeric,0) <= 0
        or coalesce(v_action->>'type','') not in ('income','expense')
        or coalesce(v_action->>'currency','') not in ('ARS','USD','EUR')
        or coalesce(v_action->>'date','') !~ '^\\d{4}-\\d{2}-\\d{2}
        or coalesce(v_action->>'category','') = '' then
        raise exception 'Invalid movement action at position %', v_count;
      end if;
      if exists (
        select 1 from public.movements m
        where m.user_id=v_user_id and m.workspace_id=p_workspace_id
          and m.description=v_action->>'description'
          and m.type=v_action->>'type'
          and m.amount=(v_action->>'amount')::numeric
          and m.currency=v_action->>'currency'
          and m.movement_date=(v_action->>'date')::date
          and m.created_at >= v_now - interval '15 minutes'
      ) then raise exception 'A movement in this batch appears to be already registered'; end if;
      insert into public.movements(user_id,workspace_id,description,type,amount,currency,category,movement_date,account_id,is_automatic)
      values(v_user_id,p_workspace_id,v_action->>'description',v_action->>'type',(v_action->>'amount')::numeric,v_action->>'currency',v_action->>'category',(v_action->>'date')::date,null,false)
      returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','movement.create','entityId',v_id));
    elsif v_action->>'action' = 'goal.create_with_contribution' then
      if coalesce(v_action->>'title','') = ''
        or coalesce((v_action->>'targetAmount')::numeric,0) <= 0
        or coalesce((v_action->>'contributionAmount')::numeric,0) <= 0
        or coalesce(v_action->>'currency','') not in ('ARS','USD','EUR')
        or coalesce(v_action->>'currency','') <> coalesce(v_action->>'contributionCurrency','')
        or coalesce(v_action->>'contributionDate','') !~ '^\\d{4}-\\d{2}-\\d{2} then
        raise exception 'Invalid goal action at position %', v_count;
      end if;
      insert into public.financial_goals(user_id,title,target_amount,currency,target_date,status)
      values(v_user_id,left(v_action->>'title',80),(v_action->>'targetAmount')::numeric,v_action->>'currency',nullif(v_action->>'targetDate','')::date,'active')
      returning id into v_goal_id;
      insert into public.financial_goal_movements(
        goal_id,user_id,type,amount,currency,goal_amount,exchange_rate,rate_source,rate_at,
        category,description,movement_date,status,source,verification_status
      ) values(
        v_goal_id,v_user_id,'income',(v_action->>'contributionAmount')::numeric,
        v_action->>'contributionCurrency',(v_action->>'contributionAmount')::numeric,1,
        'same_currency',v_now,'Aporte','Aporte inicial registrado por VERA Agent',
        (v_action->>'contributionDate')::date,'posted','manual','not_required'
      ) returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','goal.create_with_contribution','entityId',v_goal_id,'contributionId',v_id));
    else
      raise exception 'Unsupported action in atomic batch at position %', v_count;
    end if;
  end loop;

  update public.vera_agent_batch_executions set result=v_result
  where user_id=v_user_id and idempotency_key=p_idempotency_key;
  return v_result;
end;
$$;

revoke all on function public.vera_agent_execute_batch(text,uuid,jsonb) from public, anon;
grant execute on function public.vera_agent_execute_batch(text,uuid,jsonb) to authenticated;

        or coalesce(v_action->>'category','') = '' then
        raise exception 'Invalid movement action at position %', v_count;
      end if;
      if exists (
        select 1 from public.movements m
        where m.user_id=v_user_id and m.workspace_id=p_workspace_id
          and m.description=v_action->>'description'
          and m.type=v_action->>'type'
          and m.amount=(v_action->>'amount')::numeric
          and m.currency=v_action->>'currency'
          and m.movement_date=(v_action->>'date')::date
          and m.created_at >= v_now - interval '15 minutes'
      ) then raise exception 'A movement in this batch appears to be already registered'; end if;
      insert into public.movements(user_id,workspace_id,description,type,amount,currency,category,movement_date,account_id,is_automatic)
      values(v_user_id,p_workspace_id,v_action->>'description',v_action->>'type',(v_action->>'amount')::numeric,v_action->>'currency',v_action->>'category',(v_action->>'date')::date,null,false)
      returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','movement.create','entityId',v_id));
    elsif v_action->>'action' = 'goal.create_with_contribution' then
      if coalesce(v_action->>'title','') = ''
        or coalesce((v_action->>'targetAmount')::numeric,0) <= 0
        or coalesce((v_action->>'contributionAmount')::numeric,0) <= 0
        or v_action->>'currency' not in ('ARS','USD','EUR')
        or v_action->>'currency' <> v_action->>'contributionCurrency'
        or (v_action->>'contributionDate')::date is null then
        raise exception 'Invalid goal action at position %', v_count;
      end if;
      insert into public.financial_goals(user_id,title,target_amount,currency,target_date,status)
      values(v_user_id,left(v_action->>'title',80),(v_action->>'targetAmount')::numeric,v_action->>'currency',nullif(v_action->>'targetDate','')::date,'active')
      returning id into v_goal_id;
      insert into public.financial_goal_movements(
        goal_id,user_id,type,amount,currency,goal_amount,exchange_rate,rate_source,rate_at,
        category,description,movement_date,status,source,verification_status
      ) values(
        v_goal_id,v_user_id,'income',(v_action->>'contributionAmount')::numeric,
        v_action->>'contributionCurrency',(v_action->>'contributionAmount')::numeric,1,
        'same_currency',v_now,'Aporte','Aporte inicial registrado por VERA Agent',
        (v_action->>'contributionDate')::date,'posted','manual','not_required'
      ) returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','goal.create_with_contribution','entityId',v_goal_id,'contributionId',v_id));
    else
      raise exception 'Unsupported action in atomic batch at position %', v_count;
    end if;
  end loop;

  update public.vera_agent_batch_executions set result=v_result
  where user_id=v_user_id and idempotency_key=p_idempotency_key;
  return v_result;
end;
$$;

revoke all on function public.vera_agent_execute_batch(text,uuid,jsonb) from public, anon;
grant execute on function public.vera_agent_execute_batch(text,uuid,jsonb) to authenticated;
 then
        raise exception 'Invalid goal action at position %', v_count;
      end if;
      insert into public.financial_goals(user_id,title,target_amount,currency,target_date,status)
      values(v_user_id,left(v_action->>'title',80),(v_action->>'targetAmount')::numeric,v_action->>'currency',nullif(v_action->>'targetDate','')::date,'active')
      returning id into v_goal_id;
      insert into public.financial_goal_movements(
        goal_id,user_id,type,amount,currency,goal_amount,exchange_rate,rate_source,rate_at,
        category,description,movement_date,status,source,verification_status
      ) values(
        v_goal_id,v_user_id,'income',(v_action->>'contributionAmount')::numeric,
        v_action->>'contributionCurrency',(v_action->>'contributionAmount')::numeric,1,
        'same_currency',v_now,'Aporte','Aporte inicial registrado por VERA Agent',
        (v_action->>'contributionDate')::date,'posted','manual','not_required'
      ) returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','goal.create_with_contribution','entityId',v_goal_id,'contributionId',v_id));
    else
      raise exception 'Unsupported action in atomic batch at position %', v_count;
    end if;
  end loop;

  update public.vera_agent_batch_executions set result=v_result
  where user_id=v_user_id and idempotency_key=p_idempotency_key;
  return v_result;
end;
$$;

revoke all on function public.vera_agent_execute_batch(text,uuid,jsonb) from public, anon;
grant execute on function public.vera_agent_execute_batch(text,uuid,jsonb) to authenticated;

        or coalesce(v_action->>'category','') = '' then
        raise exception 'Invalid movement action at position %', v_count;
      end if;
      if exists (
        select 1 from public.movements m
        where m.user_id=v_user_id and m.workspace_id=p_workspace_id
          and m.description=v_action->>'description'
          and m.type=v_action->>'type'
          and m.amount=(v_action->>'amount')::numeric
          and m.currency=v_action->>'currency'
          and m.movement_date=(v_action->>'date')::date
          and m.created_at >= v_now - interval '15 minutes'
      ) then raise exception 'A movement in this batch appears to be already registered'; end if;
      insert into public.movements(user_id,workspace_id,description,type,amount,currency,category,movement_date,account_id,is_automatic)
      values(v_user_id,p_workspace_id,v_action->>'description',v_action->>'type',(v_action->>'amount')::numeric,v_action->>'currency',v_action->>'category',(v_action->>'date')::date,null,false)
      returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','movement.create','entityId',v_id));
    elsif v_action->>'action' = 'goal.create_with_contribution' then
      if coalesce(v_action->>'title','') = ''
        or coalesce((v_action->>'targetAmount')::numeric,0) <= 0
        or coalesce((v_action->>'contributionAmount')::numeric,0) <= 0
        or v_action->>'currency' not in ('ARS','USD','EUR')
        or v_action->>'currency' <> v_action->>'contributionCurrency'
        or (v_action->>'contributionDate')::date is null then
        raise exception 'Invalid goal action at position %', v_count;
      end if;
      insert into public.financial_goals(user_id,title,target_amount,currency,target_date,status)
      values(v_user_id,left(v_action->>'title',80),(v_action->>'targetAmount')::numeric,v_action->>'currency',nullif(v_action->>'targetDate','')::date,'active')
      returning id into v_goal_id;
      insert into public.financial_goal_movements(
        goal_id,user_id,type,amount,currency,goal_amount,exchange_rate,rate_source,rate_at,
        category,description,movement_date,status,source,verification_status
      ) values(
        v_goal_id,v_user_id,'income',(v_action->>'contributionAmount')::numeric,
        v_action->>'contributionCurrency',(v_action->>'contributionAmount')::numeric,1,
        'same_currency',v_now,'Aporte','Aporte inicial registrado por VERA Agent',
        (v_action->>'contributionDate')::date,'posted','manual','not_required'
      ) returning id into v_id;
      v_result := v_result || jsonb_build_array(jsonb_build_object('action','goal.create_with_contribution','entityId',v_goal_id,'contributionId',v_id));
    else
      raise exception 'Unsupported action in atomic batch at position %', v_count;
    end if;
  end loop;

  update public.vera_agent_batch_executions set result=v_result
  where user_id=v_user_id and idempotency_key=p_idempotency_key;
  return v_result;
end;
$$;

revoke all on function public.vera_agent_execute_batch(text,uuid,jsonb) from public, anon;
grant execute on function public.vera_agent_execute_batch(text,uuid,jsonb) to authenticated;
