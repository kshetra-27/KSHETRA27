create table public.customer_notifications(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 title text not null check(char_length(title) between 1 and 120),message text not null check(char_length(message) between 1 and 500),
 related_type text not null check(related_type in ('grocery_order','parcel')),related_id uuid not null,status text not null,
 is_read boolean not null default false,created_at timestamptz not null default now()
);
create index customer_notifications_user_created_idx on public.customer_notifications(user_id,created_at desc);
alter table public.customer_notifications enable row level security;
revoke all on public.customer_notifications from anon,authenticated;
grant select,update on public.customer_notifications to authenticated;
create policy customer_notifications_read_own on public.customer_notifications for select to authenticated using((select auth.uid())=user_id);
create policy customer_notifications_mark_read_own on public.customer_notifications for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create or replace function public.notify_grocery_order_status() returns trigger language plpgsql security definer set search_path='' as $$
begin if new.status is distinct from old.status then insert into public.customer_notifications(user_id,title,message,related_type,related_id,status) values(new.customer_id,'Grocery order update','Your grocery order status is now: '||replace(new.status::text,'_',' '),'grocery_order',new.id,new.status::text); end if; return new; end; $$;
revoke all on function public.notify_grocery_order_status() from public,anon,authenticated;
drop trigger if exists grocery_order_status_notification on public.orders;
create trigger grocery_order_status_notification after update of status on public.orders for each row execute function public.notify_grocery_order_status();
create or replace function public.notify_parcel_request_status() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from old.status then insert into public.customer_notifications(user_id,title,message,related_type,related_id,status) values(new.customer_id,'Parcel booking update','Your parcel booking status is now: '||replace(new.status,'_',' '),'parcel',new.id,new.status); end if;
 if new.quoted_fee_paise is distinct from old.quoted_fee_paise and new.quoted_fee_paise is not null then insert into public.customer_notifications(user_id,title,message,related_type,related_id,status) values(new.customer_id,'Parcel delivery fee confirmed','Your parcel delivery fee is ₹'||to_char(new.quoted_fee_paise/100.0,'FM999999990.00'),'parcel',new.id,new.status); end if;
 return new; end; $$;
revoke all on function public.notify_parcel_request_status() from public,anon,authenticated;
drop trigger if exists parcel_status_notification on public.parcel_requests;
create trigger parcel_status_notification after update of status,quoted_fee_paise on public.parcel_requests for each row execute function public.notify_parcel_request_status();