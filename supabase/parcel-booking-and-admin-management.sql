create table public.parcel_requests (
 id uuid primary key default gen_random_uuid(),customer_id uuid not null references public.profiles(id) on delete cascade,
 pickup_area text not null check(pickup_area in ('Allagadda','Ahobilam')),delivery_area text not null check(delivery_area in ('Allagadda','Ahobilam')),
 parcel_stage text not null check(parcel_stage in ('letter_cover','small_parcel','large_parcel')),
 parcel_description text not null check(char_length(trim(parcel_description)) between 2 and 300),
 pickup_address text not null check(char_length(trim(pickup_address)) between 5 and 500),delivery_address text not null check(char_length(trim(delivery_address)) between 5 and 500),
 recipient_name text not null check(char_length(trim(recipient_name)) between 2 and 120),recipient_phone text not null check(char_length(trim(recipient_phone)) between 8 and 20),
 sender_phone text not null check(char_length(trim(sender_phone)) between 8 and 20),waiting_minutes integer not null default 0 check(waiting_minutes between 0 and 240),
 quoted_fee_paise integer check(quoted_fee_paise is null or quoted_fee_paise>=0),
 status text not null default 'requested' check(status in ('requested','quoted','accepted','assigned','picked_up','in_transit','delivered','cancelled')),
 trip_id uuid references public.trips(id) on delete set null,customer_note text,admin_note text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(pickup_area<>delivery_area),check(not(pickup_area='Ahobilam' and delivery_area='Ahobilam'))
);
create index parcel_requests_customer_created_idx on public.parcel_requests(customer_id,created_at desc);
create index parcel_requests_status_created_idx on public.parcel_requests(status,created_at);
alter table public.parcel_requests enable row level security;
revoke all on public.parcel_requests from anon,authenticated;
grant select,insert on public.parcel_requests to authenticated;
create policy parcel_requests_insert_own on public.parcel_requests for insert to authenticated with check((select auth.uid())=customer_id);
create policy parcel_requests_read_own on public.parcel_requests for select to authenticated using((select auth.uid())=customer_id);
create or replace function public.admin_list_parcel_requests()
returns table(id uuid,customer_id uuid,pickup_area text,delivery_area text,parcel_stage text,parcel_description text,pickup_address text,delivery_address text,recipient_name text,recipient_phone text,sender_phone text,waiting_minutes integer,quoted_fee_paise integer,status text,trip_id uuid,customer_note text,created_at timestamptz)
language sql security definer set search_path='' as $$ select p.id,p.customer_id,p.pickup_area,p.delivery_area,p.parcel_stage,p.parcel_description,p.pickup_address,p.delivery_address,p.recipient_name,p.recipient_phone,p.sender_phone,p.waiting_minutes,p.quoted_fee_paise,p.status,p.trip_id,p.customer_note,p.created_at from public.parcel_requests p where p.status not in ('delivered','cancelled') order by p.created_at asc; $$;
revoke all on function public.admin_list_parcel_requests() from public,anon,authenticated;
grant execute on function public.admin_list_parcel_requests() to service_role;
create or replace function public.admin_update_parcel_request(p_id uuid,p_status text,p_fee_paise integer default null,p_trip_id uuid default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('quoted','accepted','assigned','picked_up','in_transit','delivered','cancelled') then raise exception 'INVALID_PARCEL_STATUS'; end if;
 if p_fee_paise is not null and p_fee_paise<0 then raise exception 'INVALID_FEE'; end if;
 update public.parcel_requests set status=p_status,quoted_fee_paise=coalesce(p_fee_paise,quoted_fee_paise),trip_id=coalesce(p_trip_id,trip_id),admin_note=case when p_note is null then admin_note else left(p_note,500) end,updated_at=now() where id=p_id;
 if not found then raise exception 'PARCEL_NOT_FOUND'; end if;
 return jsonb_build_object('success',true,'status',p_status);
end; $$;
revoke all on function public.admin_update_parcel_request(uuid,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_update_parcel_request(uuid,text,integer,uuid,text) to service_role;
