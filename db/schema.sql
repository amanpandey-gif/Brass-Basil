-- Basil & Brass Headcount Desk schema (idempotent; safe to run repeatedly)

create table if not exists runs (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  event_name text not null default '',
  capacity int not null,
  host_email text not null,
  gap_min numeric not null,
  window_min numeric not null,
  started_at timestamptz not null,
  closes_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'closed', 'superseded')),
  closed_at timestamptz,
  report_text text,
  warnings jsonb not null default '[]',
  file_name text,
  created_at timestamptz not null default now()
);
create index if not exists runs_status_idx on runs (status, closes_at);
create index if not exists runs_event_idx on runs (event_id, created_at desc);

create table if not exists guests (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references runs (id) on delete cascade,
  guest_id text not null,
  name text not null default '',
  email text not null,
  vip boolean not null default false,
  row_order int not null,
  state text not null default 'awaiting' check (state in ('awaiting', 'attending', 'declined', 'clarifying', 'unclear')),
  intent text,
  plus_ones int not null default 0,
  dietary jsonb not null default '[]',
  do_not_contact boolean not null default false,
  muted boolean not null default false,
  replied boolean not null default false,
  clarify_sent_at timestamptz,
  clear_yes_at timestamptz,
  last_reply_at timestamptz,
  last_reply_text text,
  final_status text,
  final_seats int,
  reminders_sent int not null default 0,
  bounced boolean not null default false,
  unique (run_id, guest_id),
  unique (run_id, email)
);
create index if not exists guests_email_idx on guests (email);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references runs (id) on delete cascade,
  guest_id text,
  direction text not null check (direction in ('out', 'in')),
  kind text not null,
  dedupe_key text,
  to_email text,
  from_email text,
  subject text not null default '',
  body_text text not null default '',
  smtp_message_id text,
  in_reply_to text,
  references_ids text,
  parsed jsonb,
  status text not null default 'queued',
  priority int not null default 5,
  attempts int not null default 0,
  error text,
  send_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
-- One-shot emails (invite, reminders, clarify, confirm, waitlist, escalation, final, file_error) can never be sent twice.
create unique index if not exists messages_dedupe_idx on messages (dedupe_key);
create index if not exists messages_queue_idx on messages (status, priority, send_after) where direction = 'out';
create index if not exists messages_run_idx on messages (run_id, created_at);
create index if not exists messages_smtp_idx on messages (smtp_message_id);

create table if not exists inbound_seen (
  message_id text primary key,
  processed_at timestamptz not null default now()
);

create table if not exists tick_lock (
  id int primary key,
  locked_until timestamptz not null default 'epoch',
  holder text,
  last_tick_at timestamptz not null default 'epoch',
  last_imap_uid bigint not null default 0
);
insert into tick_lock (id) values (1) on conflict (id) do nothing;

create table if not exists event_log (
  id bigserial primary key,
  run_id uuid references runs (id) on delete cascade,
  guest_id text,
  at timestamptz not null default now(),
  type text not null,
  detail text not null default ''
);
create index if not exists event_log_run_idx on event_log (run_id, at desc);

create table if not exists rejected_uploads (
  id uuid primary key default gen_random_uuid(),
  event_id text,
  event_name text,
  host_email text,
  file_name text,
  errors jsonb not null,
  warnings jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- Private per-guest link for the RSVP page (added after first release; safe to re-run).
alter table guests add column if not exists rsvp_token text not null default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists guests_rsvp_token_idx on guests (rsvp_token);

-- When the inbox was last read successfully (separate from page-load ticks), so closing waits for fresh replies.
alter table tick_lock add column if not exists last_inbox_at timestamptz not null default 'epoch';
alter table tick_lock add column if not exists last_inbox_ok_at timestamptz not null default 'epoch';
