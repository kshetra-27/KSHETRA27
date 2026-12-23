create table if not exists public.trip_locations(
 trip_id uuid primary key references public.trips(id) on delete cascade,
 rider_id uuid not null references public.profiles(id) on delete cascade,
 latitude double precision not null check(latitude between -90 and 90),
 longitude double precision not null check(longitude between -180 and 180),
 accuracy_m double precision,
 updated_at timestamptz not null default now()
);
alter table public.trip_locations enable row level security;
revoke all on public.trip_locations from anon,authenticated;
create or replace function public.rider_update_trip_location(p_trip_id uuid,p_latitude double precision,p_longitude double precision,p_accuracy_m double precision default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_rider uuid;
begin
 if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
 if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then raise exception 'INVALID_COORDINATES'; end if;
 select rider_id into v_rider from public.trips where id=p_trip_id and status::text='started';
 if v_rider is null or v_rider <> auth.uid() then raise exception 'ACTIVE_ASSIGNED_TRIP_REQUIRED'; end if;
 insert into public.trip_locations(trip_id,rider_id,latitude,longitude,accuracy_m,updated_at)
 values(p_trip_id,auth.uid(),p_latitude,p_longitude,case when p_accuracy_m between 0 and 10000 then p_accuracy_m else null end,now())
 on conflict(trip_id) do update set rider_id=excluded.rider_id,latitude=excluded.latitude,longitude=excluded.longitude,accuracy_m=excluded.accuracy_m,updated_at=now();
 return jsonb_build_object('success',true,'updated_at',now());
end; $$;
revoke all on function public.rider_update_trip_location(uuid,double precision,double precision,double precision) from public,anon;
grant execute on function public.rider_update_trip_location(uuid,double precision,double precision,double precision) to authenticated;
create or replace function public.customer_get_trip_location(p_trip_id uuid)
returns table(latitude double precision,longitude double precision,accuracy_m double precision,updated_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED'; end if;
 if not exists(select 1 from public.orders o where o.trip_id=p_trip_id and o.customer_id=auth.uid())
    and not exists(select 1 from public.parcel_requests p where p.trip_id=p_trip_id and p.customer_id=auth.uid()) then
   raise exception 'TRIP_NOT_LINKED_TO_YOUR_BOOKING';
 end if;
 return query select l.latitude,l.longitude,l.accuracy_m,l.updated_at
 from public.trip_locations l join public.trips t on t.id=l.trip_id
 where l.trip_id=p_trip_id and t.status::text='started' and l.updated_at>now()-interval '2 minutes';
end; $$;
revoke all on function public.customer_get_trip_location(uuid) from public,anon;
grant execute on function public.customer_get_trip_location(uuid) to authenticated;