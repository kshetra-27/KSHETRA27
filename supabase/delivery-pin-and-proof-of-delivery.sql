-- KSHETRA27 delivery PIN and proof-of-delivery workflow.
-- PIN challenges are kept in a separate customer-readable table so riders cannot read them.
alter table public.orders drop column if exists delivery_pin;
alter table public.orders drop column if exists delivery_pin_attempts;
alter table public.parcel_requests drop column if exists delivery_pin;
alter table public.parcel_requests drop column if exists delivery_pin_attempts;

create table if not exists public.delivery_challenges (
 id uuid primary key default gen_random_uuid(),
 booking_kind text not null check (booking_kind in ('order','parcel')),
 order_id uuid unique references public.orders(id) on delete cascade,
 parcel_id uuid unique references public.parcel_requests(id) on delete cascade,
 customer_id uuid not null references public.profiles(id),
 trip_id uuid not null references public.trips(id),
 pin text not null check (pin ~ '^[0-9]{6}$'),
 attempts integer not null default 0 check (attempts between 0 and 5),
 created_at timestamptz not null default now(),
 constraint delivery_challenge_one_booking check ((order_id is not null)::int + (parcel_id is not null)::int = 1)
);
alter table public.delivery_challenges enable row level security;
revoke all on public.delivery_challenges from anon,authenticated;
grant select on public.delivery_challenges to authenticated;
drop policy if exists delivery_challenge_customer_read on public.delivery_challenges;
create policy delivery_challenge_customer_read on public.delivery_challenges for select to authenticated using (customer_id=(select auth.uid()));

create table if not exists public.delivery_proofs (
 id uuid primary key default gen_random_uuid(),
 order_id uuid unique references public.orders(id) on delete set null,
 parcel_id uuid unique references public.parcel_requests(id) on delete set null,
 customer_id uuid not null references public.profiles(id),
 rider_id uuid not null references public.profiles(id),
 trip_id uuid not null references public.trips(id),
 recipient_name text not null check (length(trim(recipient_name)) between 2 and 120),
 delivered_at timestamptz not null default now(),
 constraint delivery_proof_one_booking check ((order_id is not null)::int + (parcel_id is not null)::int = 1)
);
alter table public.delivery_proofs enable row level security;
revoke all on public.delivery_proofs from anon,authenticated;
grant select on public.delivery_proofs to authenticated;
drop policy if exists delivery_proof_customer_read on public.delivery_proofs;
create policy delivery_proof_customer_read on public.delivery_proofs for select to authenticated using (customer_id=(select auth.uid()));
drop policy if exists delivery_proof_rider_read on public.delivery_proofs;
create policy delivery_proof_rider_read on public.delivery_proofs for select to authenticated using (rider_id=(select auth.uid()));

create or replace function public.admin_dispatch_assign_order(p_order_id uuid,p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype; t public.trips%rowtype; pin text;
begin
 select * into o from public.orders where id=p_order_id for update;
 if not found then raise exception 'ORDER_NOT_FOUND'; end if;
 if o.trip_id is not null or o.status not in ('accepted','packed') then raise exception 'ORDER_NOT_READY_OR_ALREADY_ASSIGNED'; end if;
 if o.order_type <> 'grocery' or not (o.pickup_area='Allagadda' and o.delivery_area in ('Allagadda','Ahobilam')) then raise exception 'ORDER_ROUTE_NOT_SUPPORTED'; end if;
 select * into t from public.trips where id=p_trip_id for update;
 if not found or t.status <> 'assigned' then raise exception 'TRIP_NOT_AVAILABLE'; end if;
 if t.origin_area <> 'Allagadda' or t.destination_area <> 'Ahobilam' then raise exception 'TRIP_ROUTE_NOT_SUPPORTED'; end if;
 pin:=translate(substr(replace(gen_random_uuid()::text,'-',''),1,6),'abcdef','012345');
 insert into public.trip_assignments(trip_id,order_id) values(p_trip_id,p_order_id);
 update public.orders set trip_id=p_trip_id,status='assigned' where id=p_order_id;
 insert into public.delivery_challenges(booking_kind,order_id,customer_id,trip_id,pin) values('order',p_order_id,o.customer_id,p_trip_id,pin);
 return jsonb_build_object('success',true,'order_id',p_order_id,'trip_id',p_trip_id);
end; $$;
revoke all on function public.admin_dispatch_assign_order(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_dispatch_assign_order(uuid,uuid) to service_role;

create or replace function public.admin_dispatch_assign_parcel(p_parcel_id uuid,p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare p public.parcel_requests%rowtype; t public.trips%rowtype; pin text;
begin
 select * into p from public.parcel_requests where id=p_parcel_id for update;
 if not found then raise exception 'PARCEL_NOT_FOUND'; end if;
 if p.trip_id is not null or p.status <> 'accepted' then raise exception 'PARCEL_NOT_ACCEPTED_OR_ALREADY_ASSIGNED'; end if;
 if not ((p.pickup_area='Allagadda' and p.delivery_area='Ahobilam') or (p.pickup_area='Ahobilam' and p.delivery_area='Allagadda')) then raise exception 'PARCEL_ROUTE_NOT_SUPPORTED'; end if;
 select * into t from public.trips where id=p_trip_id for update;
 if not found or t.status <> 'assigned' then raise exception 'TRIP_NOT_AVAILABLE'; end if;
 if t.origin_area <> 'Allagadda' or t.destination_area <> 'Ahobilam' then raise exception 'TRIP_ROUTE_NOT_SUPPORTED'; end if;
 pin:=translate(substr(replace(gen_random_uuid()::text,'-',''),1,6),'abcdef','012345');
 update public.parcel_requests set trip_id=p_trip_id,status='assigned',updated_at=now() where id=p_parcel_id;
 insert into public.delivery_challenges(booking_kind,parcel_id,customer_id,trip_id,pin) values('parcel',p_parcel_id,p.customer_id,p_trip_id,pin);
 return jsonb_build_object('success',true,'parcel_id',p_parcel_id,'trip_id',p_trip_id);
end; $$;
revoke all on function public.admin_dispatch_assign_parcel(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_dispatch_assign_parcel(uuid,uuid) to service_role;

create or replace function public.rider_complete_delivery(p_kind text,p_booking_id uuid,p_pin text,p_recipient_name text,p_rider_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare trip_id uuid; customer_id uuid; current_status text; expected_pin text; attempts integer; challenge_id uuid;
begin
 if p_kind='order' then
  select o.trip_id,o.customer_id,o.status::text into trip_id,customer_id,current_status from public.orders o where o.id=p_booking_id and o.order_type='grocery' for update;
 elsif p_kind='parcel' then
  select p.trip_id,p.customer_id,p.status into trip_id,customer_id,current_status from public.parcel_requests p where p.id=p_booking_id for update;
 else return jsonb_build_object('success',false,'error','INVALID_BOOKING_TYPE'); end if;
 if trip_id is null then return jsonb_build_object('success',false,'error','BOOKING_NOT_ASSIGNED'); end if;
 if p_kind='order' then
  select id,pin,attempts into challenge_id,expected_pin,attempts from public.delivery_challenges where order_id=p_booking_id and booking_kind='order' for update;
 else
  select id,pin,attempts into challenge_id,expected_pin,attempts from public.delivery_challenges where parcel_id=p_booking_id and booking_kind='parcel' for update;
 end if;
 if challenge_id is null then return jsonb_build_object('success',false,'error','PIN_NOT_AVAILABLE'); end if;
 if attempts>=5 then return jsonb_build_object('success',false,'error','PIN_ATTEMPTS_EXCEEDED'); end if;
 if expected_pin<>p_pin then
  update public.delivery_challenges set attempts=attempts+1 where id=challenge_id;
  return jsonb_build_object('success',false,'error','INVALID_DELIVERY_PIN','attempts_remaining',4-attempts);
 end if;
 if length(trim(coalesce(p_recipient_name,'')))<2 or length(trim(p_recipient_name))>120 then return jsonb_build_object('success',false,'error','INVALID_RECIPIENT_NAME'); end if;
 if current_status not in ('assigned','picked_up','in_transit') then return jsonb_build_object('success',false,'error','BOOKING_NOT_DELIVERABLE'); end if;
 if not exists(select 1 from public.trips t where t.id=trip_id and t.rider_id=p_rider_id and t.status='started') then return jsonb_build_object('success',false,'error','RIDER_NOT_ASSIGNED_TO_ACTIVE_TRIP'); end if;
 if p_kind='order' then
  update public.orders set status='delivered' where id=p_booking_id;
  insert into public.delivery_proofs(order_id,customer_id,rider_id,trip_id,recipient_name) values(p_booking_id,customer_id,p_rider_id,trip_id,trim(p_recipient_name));
 else
  update public.parcel_requests set status='delivered',updated_at=now() where id=p_booking_id;
  insert into public.delivery_proofs(parcel_id,customer_id,rider_id,trip_id,recipient_name) values(p_booking_id,customer_id,p_rider_id,trip_id,trim(p_recipient_name));
 end if;
 delete from public.delivery_challenges where id=challenge_id;
 return jsonb_build_object('success',true,'delivered_at',now());
end; $$;
revoke all on function public.rider_complete_delivery(text,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.rider_complete_delivery(text,uuid,text,text,uuid) to service_role;
-- Do not let a rider complete the round trip while any assigned delivery remains open.
create or replace function public.rider_update_trip_status(p_trip_id uuid,p_new_status public.trip_status)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare t public.trips%rowtype;
begin
 select * into t from public.trips where id=p_trip_id and rider_id=(select auth.uid()) for update;
 if not found then raise exception 'TRIP_NOT_FOUND'; end if;
 if not ((t.status='assigned' and p_new_status='started') or (t.status='started' and p_new_status='completed')) then
   raise exception 'INVALID_TRIP_STATUS_TRANSITION';
 end if;
 if p_new_status='completed' and (
   exists(select 1 from public.orders o where o.trip_id=t.id and o.status<>'delivered' and o.status<>'cancelled')
   or exists(select 1 from public.parcel_requests p where p.trip_id=t.id and p.status<>'delivered' and p.status<>'cancelled')
 ) then raise exception 'PENDING_DELIVERIES_REMAIN'; end if;
 update public.trips set status=p_new_status where id=t.id;
 return jsonb_build_object('success',true,'status',p_new_status);
end;
$$;
revoke all on function public.rider_update_trip_status(uuid,public.trip_status) from public,anon;
grant execute on function public.rider_update_trip_status(uuid,public.trip_status) to authenticated;
