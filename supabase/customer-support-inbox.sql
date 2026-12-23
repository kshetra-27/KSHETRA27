-- KSHETRA27 authenticated customer support inbox.
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (char_length(subject) between 4 and 140),
  category text not null check (category in ('order','parcel','payment','account','other')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  priority text not null default 'normal' check (priority in ('normal','high')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create index if not exists support_tickets_customer_recent_idx
  on public.support_tickets(customer_id, last_message_at desc);
create index if not exists support_tickets_status_recent_idx
  on public.support_tickets(status, last_message_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  sender_role text not null check (sender_role in ('customer','admin')),
  message text not null check (char_length(message) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket_created_idx
  on public.support_messages(ticket_id, created_at asc);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
revoke all on public.support_tickets, public.support_messages from public, anon, authenticated;
grant all on public.support_tickets, public.support_messages to service_role;

alter table public.customer_notifications
  drop constraint if exists customer_notifications_related_type_check;
alter table public.customer_notifications
  add constraint customer_notifications_related_type_check
  check (related_type in ('grocery_order','parcel','support_ticket'));

create or replace function private.notify_customer_support_reply()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_subject text;
  v_status text;
begin
  if new.sender_role <> 'admin' then return new; end if;
  select customer_id, subject, status
    into v_customer_id, v_subject, v_status
  from public.support_tickets where id = new.ticket_id;
  if v_customer_id is null then return new; end if;
  insert into public.customer_notifications
    (user_id,title,message,related_type,related_id,status,is_read)
  values
    (v_customer_id,'KSHETRA27 support replied',
     left('There is a new reply on your support ticket "' || v_subject || '": ' || new.message,500),
     'support_ticket',new.ticket_id,v_status,false);
  return new;
end;
$$;
revoke all on function private.notify_customer_support_reply() from public, anon, authenticated;
drop trigger if exists support_reply_customer_notification on public.support_messages;
create trigger support_reply_customer_notification
after insert on public.support_messages
for each row execute function private.notify_customer_support_reply();
