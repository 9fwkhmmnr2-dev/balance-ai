create index if not exists finance_organizer_tasks_completed_at_idx
  on public.finance_organizer_tasks (completed_at)
  where status = 'completed' and completed_at is not null;

select cron.schedule(
  'organizer-task-retention',
  '*/15 * * * *',
  $job$
    delete from public.finance_organizer_tasks
    where status = 'completed'
      and completed_at is not null
      and completed_at <= now() - interval '8 hours';
  $job$
);
