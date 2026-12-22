-- PayPal subscription bookkeeping. Only trusted server code (service_role) may write.
create table if not exists public.paypal_subscription_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  paypal_subscription_id text not null unique,
  paypal_plan_id text not null,
  billing_interval text not null check (billing_interval in ('monthly','annual')),
  status text not null default 'APPROVAL_PENDING'
    check (status in ('APPROVAL_PENDING','ACTIVE','CANCELLED','SUSPENDED','EXPIRED')),
  next_billing_time timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists paypal_subscription_records_user_idx
  on public.paypal_subscription_records(user_id, created_at desc);

create table if not exists public.paypal_webhook_events (
  event_id text primary key,
  event_type text not null,
  paypal_subscription_id text,
  processed_at timestamptz not null default now()
);

alter table public.paypal_subscription_records enable row level security;
alter table public.paypal_webhook_events enable row level security;
revoke all on public.paypal_subscription_records from anon, authenticated;
revoke all on public.paypal_webhook_events from anon, authenticated;
