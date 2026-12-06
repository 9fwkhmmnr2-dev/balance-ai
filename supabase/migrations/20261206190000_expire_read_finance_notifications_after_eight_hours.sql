-- Keep read notifications for eight hours, except FINANCE WRAPPED notices.
-- The pg_cron job checks every minute so expired items are removed automatically.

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
    and read_at <= now() - interval '8 hours'
    and not (
      lower(coalesce(notification_type, '')) like '%wrapped%'
      or lower(coalesce(source_module, '')) like '%wrapped%'
      or lower(coalesce(title, '')) like '%wrapped%'
      or lower(coalesce(payload ->> 'kind', '')) = 'wrapped'
      or lower(coalesce(payload ->> 'content_type', '')) = 'wrapped'
      or lower(coalesce(payload ->> 'is_wrapped', 'false')) = 'true'
    );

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
  '* * * * *',
  'select public.delete_expired_read_finance_notifications();'
);
