create table public.rider_applications (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
 full_name text not null check(char_length(trim(full_name)) between 2 and 120),
 phone text not null check(char_length(trim(phone)) between 8 and 20),
 vehicle_type text not null default 'Bike' check(vehicle_type='Bike'),
 registration_number text not null check(char_length(trim(registration_number)) between 4 and 20),
 area text not null check(area in ('Allagadda','Ahobilam')),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 admin_note text,created_at timestamptz not null default now(),reviewed_at timestamptz
);
create unique index rider_one_pending_application on public.rider_applications(user_id) where status='pending';
create index rider_applications_status_created_idx on public.rider_applications(status,created_at);
alter table public.rider_applications enable row level security;
revoke all on public.rider_applications from anon,authenticated;
grant select,insert on public.rider_applications to authenticated;
create policy rider_applications_insert_own on public.rider_applications for insert to authenticated with check((select auth.uid())=user_id);
create policy rider_applications_read_own on public.rider_applications for select to authenticated using((select auth.uid())=user_id);
create or replace function public.admin_list_rider_applications()
returns table(id uuid,user_id uuid,full_name text,phone text,vehicle_type text,registration_number text,area text,created_at timestamptz)
language sql security definer set search_path='' as $$ select a.id,a.user_id,a.full_name,a.phone,a.vehicle_type,a.registration_number,a.area,a.created_at from public.rider_applications a where a.status='pending' order by a.created_at asc; $$;
revoke all on function public.admin_list_rider_applications() from public,anon,authenticated;
grant execute on function public.admin_list_rider_applications() to service_role;
create or replace function public.admin_review_rider_application(p_application_id uuid,p_approve boolean,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.rider_applications%rowtype;
begin
 select * into a from public.rider_applications where id=p_application_id and status='pending' for update;
 if not found then raise exception 'APPLICATION_NOT_PENDING'; end if;
 if p_approve then
  update public.profiles set role='rider',full_name=a.full_name,phone=a.phone where id=a.user_id;
  update public.rider_applications set status='approved',admin_note=nullif(left(coalesce(p_admin_note,''),500),''),reviewed_at=now() where id=a.id;
  return jsonb_build_object('success',true,'status','approved');
 else
  update public.rider_applications set status='rejected',admin_note=nullif(left(coalesce(p_admin_note,''),500),''),reviewed_at=now() where id=a.id;
  return jsonb_build_object('success',true,'status','rejected');
 end if;
end; $$;
revoke all on function public.admin_review_rider_application(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.admin_review_rider_application(uuid,boolean,text) to service_role;
create or replace function public.rider_update_trip_status(p_trip_id uuid,p_new_status public.trip_status)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.trips%rowtype;
begin
 select * into t from public.trips where id=p_trip_id and rider_id=(select auth.uid()) for update;
 if not found then raise exception 'TRIP_NOT_FOUND'; end if;
 if not ((t.status='assigned' and p_new_status='started') or (t.status='started' and p_new_status='completed')) then raise exception 'INVALID_TRIP_STATUS_TRANSITION'; end if;
 update public.trips set status=p_new_status where id=t.id;
 if p_new_status='completed' then update public.orders set status='delivered' where trip_id=t.id and status in ('assigned','picked_up','in_transit'); end if;
 return jsonb_build_object('success',true,'status',p_new_status);
end; $$;
revoke all on function public.rider_update_trip_status(uuid,public.trip_status) from public,anon;
grant execute on function public.rider_update_trip_status(uuid,public.trip_status) to authenticated;


create or replace function public.admin_list_approved_riders()
returns table(id uuid,full_name text,phone text)
language sql security definer set search_path=''
as $$ select id,full_name,phone from public.profiles where role='rider'::public.account_role order by full_name; $$;
revoke all on function public.admin_list_approved_riders() from public,anon,authenticated;
grant execute on function public.admin_list_approved_riders() to service_role;
