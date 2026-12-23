create table public.trip_locations(
 trip_id uuid primary key references public.trips(id) on delete cascade,
 rider_id uuid not null references public.profiles(id) on delete cascade,
 latitude double precision not null check(latitude between -90 and 90),
 longitude double precision not null check(longitude between -180 and 180),
 accuracy_m double precision,
 updated_at timestamptz not null default now()
);
alter table public.trip_locations enable row level security;
revoke all on public.trip_locations from anon,authenticated;
grant select,insert,update on public.trip_locations to authenticated;
create policy trip_locations_read_authorized on public.trip_locations for select to authenticated using (
 rider_id=(select auth.uid())
 or exists(select 1 from public.orders o where o.trip_id=trip_locations.trip_id and o.customer_id=(select auth.uid()))
 or exists(select 1 from public.trip_assignments ta join public.orders o on o.id=ta.order_id where ta.trip_id=trip_locations.trip_id and o.customer_id=(select auth.uid()))
 or exists(select 1 from public.parcel_requests p where p.trip_id=trip_locations.trip_id and p.customer_id=(select auth.uid()))
);
create policy trip_locations_rider_insert on public.trip_locations for insert to authenticated with check (
 rider_id=(select auth.uid()) and exists(select 1 from public.trips t where t.id=trip_id and t.rider_id=(select auth.uid()) and t.status::text='started')
);
create policy trip_locations_rider_update on public.trip_locations for update to authenticated using (
 rider_id=(select auth.uid()) and exists(select 1 from public.trips t where t.id=trip_id and t.rider_id=(select auth.uid()) and t.status::text='started')
) with check (
 rider_id=(select auth.uid()) and exists(select 1 from public.trips t where t.id=trip_id and t.rider_id=(select auth.uid()) and t.status::text='started')
);
create function public.rider_update_trip_location(p_trip_id uuid,p_latitude double precision,p_longitude double precision,p_accuracy_m double precision default null)
returns jsonb language plpgsql security invoker set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
 if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then raise exception 'INVALID_COORDINATES'; end if;
 insert into public.trip_locations(trip_id,rider_id,latitude,longitude,accuracy_m,updated_at)
 values(p_trip_id,auth.uid(),p_latitude,p_longitude,case when p_accuracy_m between 0 and 10000 then p_accuracy_m else null end,now())
 on conflict(trip_id) do update set rider_id=excluded.rider_id,latitude=excluded.latitude,longitude=excluded.longitude,accuracy_m=excluded.accuracy_m,updated_at=now();
 return jsonb_build_object('success',true,'updated_at',now());
end; $$;
revoke all on function public.rider_update_trip_location(uuid,double precision,double precision,double precision) from public,anon;
grant execute on function public.rider_update_trip_location(uuid,double precision,double precision,double precision) to authenticated;
create function public.customer_get_trip_location(p_trip_id uuid)
returns table(latitude double precision,longitude double precision,accuracy_m double precision,updated_at timestamptz)
language sql security invoker set search_path=''
as $$
 select l.latitude,l.longitude,l.accuracy_m,l.updated_at
 from public.trip_locations l
 where l.trip_id=p_trip_id and l.updated_at>now()-interval '2 minutes'
   and (exists(select 1 from public.orders o where o.trip_id=p_trip_id and o.customer_id=(select auth.uid()))
     or exists(select 1 from public.trip_assignments ta join public.orders o on o.id=ta.order_id where ta.trip_id=p_trip_id and o.customer_id=(select auth.uid()))
     or exists(select 1 from public.parcel_requests p where p.trip_id=p_trip_id and p.customer_id=(select auth.uid())))
$$;
revoke all on function public.customer_get_trip_location(uuid) from public,anon;
grant execute on function public.customer_get_trip_location(uuid) to authenticated;
create function public.clear_trip_location_when_finished()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.status::text <> 'started' then delete from public.trip_locations where trip_id=new.id; end if;
 return new;
end; $$;
revoke all on function public.clear_trip_location_when_finished() from public,anon,authenticated;
create trigger clear_trip_location_after_trip after update of status on public.trips for each row execute function public.clear_trip_location_when_finished();