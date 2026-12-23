-- KSHETRA27 admin-only dispatch assignment RPCs.
-- These functions are called only by the authenticated admin Edge Function.
create or replace function public.admin_dispatch_assign_order(p_order_id uuid,p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare o public.orders%rowtype; t public.trips%rowtype;
begin
 select * into o from public.orders where id=p_order_id for update;
 if not found then raise exception 'ORDER_NOT_FOUND'; end if;
 if o.trip_id is not null or o.status not in ('accepted','packed') then raise exception 'ORDER_NOT_READY_OR_ALREADY_ASSIGNED'; end if;
 if o.order_type <> 'grocery' or not ((o.pickup_area='Allagadda' and o.delivery_area in ('Allagadda','Ahobilam'))) then raise exception 'ORDER_ROUTE_NOT_SUPPORTED'; end if;
 select * into t from public.trips where id=p_trip_id for update;
 if not found or t.status <> 'assigned' then raise exception 'TRIP_NOT_AVAILABLE'; end if;
 if t.origin_area <> 'Allagadda' or t.destination_area <> 'Ahobilam' then raise exception 'TRIP_ROUTE_NOT_SUPPORTED'; end if;
 insert into public.trip_assignments(trip_id,order_id) values(p_trip_id,p_order_id);
 update public.orders set trip_id=p_trip_id,status='assigned' where id=p_order_id;
 return jsonb_build_object('success',true,'order_id',p_order_id,'trip_id',p_trip_id);
end; $$;
revoke all on function public.admin_dispatch_assign_order(uuid,uuid) from public, anon, authenticated;
grant execute on function public.admin_dispatch_assign_order(uuid,uuid) to service_role;

create or replace function public.admin_dispatch_assign_parcel(p_parcel_id uuid,p_trip_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare p public.parcel_requests%rowtype; t public.trips%rowtype;
begin
 select * into p from public.parcel_requests where id=p_parcel_id for update;
 if not found then raise exception 'PARCEL_NOT_FOUND'; end if;
 if p.trip_id is not null or p.status <> 'accepted' then raise exception 'PARCEL_NOT_ACCEPTED_OR_ALREADY_ASSIGNED'; end if;
 if not ((p.pickup_area='Allagadda' and p.delivery_area='Ahobilam') or (p.pickup_area='Ahobilam' and p.delivery_area='Allagadda')) then raise exception 'PARCEL_ROUTE_NOT_SUPPORTED'; end if;
 select * into t from public.trips where id=p_trip_id for update;
 if not found or t.status <> 'assigned' then raise exception 'TRIP_NOT_AVAILABLE'; end if;
 if t.origin_area <> 'Allagadda' or t.destination_area <> 'Ahobilam' then raise exception 'TRIP_ROUTE_NOT_SUPPORTED'; end if;
 update public.parcel_requests set trip_id=p_trip_id,status='assigned',updated_at=now() where id=p_parcel_id;
 return jsonb_build_object('success',true,'parcel_id',p_parcel_id,'trip_id',p_trip_id);
end; $$;
revoke all on function public.admin_dispatch_assign_parcel(uuid,uuid) from public, anon, authenticated;
grant execute on function public.admin_dispatch_assign_parcel(uuid,uuid) to service_role;
