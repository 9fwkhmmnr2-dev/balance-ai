create extension if not exists pg_cron;

create index if not exists finance_notifications_read_expiry_idx
  on public.finance_notifications (read_at)
  where status = 'read' and read_at is not null;

create or replace function public.delete_expired_read_finance_notifications()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_count bigint;
begin
  delete from public.finance_notifications
  where status = 'read'
    and read_at is not null
    and read_at <= now() - interval '12 hours';

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.delete_expired_read_finance_notifications() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'delete-expired-read-finance-notifications';
exception
  when undefined_table or undefined_function then
    null;
end;
$$;

select cron.schedule(
  'delete-expired-read-finance-notifications',
  '*/15 * * * *',
  'select public.delete_expired_read_finance_notifications();'
);
