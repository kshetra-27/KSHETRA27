create table public.shop_owner_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  shop_name text not null check (char_length(trim(shop_name)) between 2 and 120),
  area text not null check (area in ('Allagadda','Ahobilam')),
  address text not null check (char_length(trim(address)) between 5 and 500),
  phone text not null check (char_length(trim(phone)) between 8 and 20),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create unique index shop_owner_one_pending_application on public.shop_owner_applications(user_id) where status='pending';
create index shop_owner_applications_status_created_idx on public.shop_owner_applications(status,created_at);
alter table public.shop_owner_applications enable row level security;
revoke all on public.shop_owner_applications from anon, authenticated;
grant select,insert on public.shop_owner_applications to authenticated;
create policy shop_owner_applications_insert_own on public.shop_owner_applications for insert to authenticated with check ((select auth.uid()) = user_id);
create policy shop_owner_applications_read_own on public.shop_owner_applications for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.admin_list_shop_owner_applications()
returns table (id uuid,user_id uuid,shop_name text,area text,address text,phone text,status text,created_at timestamptz,applicant_name text)
language sql security definer set search_path = ''
as $$
 select a.id,a.user_id,a.shop_name,a.area,a.address,a.phone,a.status,a.created_at,p.full_name
 from public.shop_owner_applications a join public.profiles p on p.id=a.user_id
 where a.status='pending' order by a.created_at asc;
$$;
revoke all on function public.admin_list_shop_owner_applications() from public,anon,authenticated;
grant execute on function public.admin_list_shop_owner_applications() to service_role;

create or replace function public.admin_review_shop_owner_application(p_application_id uuid,p_approve boolean,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare a public.shop_owner_applications%rowtype; new_shop_id uuid;
begin
 select * into a from public.shop_owner_applications where id=p_application_id and status='pending' for update;
 if not found then raise exception 'APPLICATION_NOT_PENDING'; end if;
 if p_approve then
   update public.profiles set role='shop_owner' where id=a.user_id;
   insert into public.shops(owner_id,name,area,address,phone,is_active)
   values(a.user_id,a.shop_name,a.area,a.address,a.phone,true) returning id into new_shop_id;
   update public.shop_owner_applications set status='approved',admin_note=nullif(left(coalesce(p_admin_note,''),500),''),reviewed_at=now() where id=a.id;
   return jsonb_build_object('success',true,'status','approved','shop_id',new_shop_id);
 else
   update public.shop_owner_applications set status='rejected',admin_note=nullif(left(coalesce(p_admin_note,''),500),''),reviewed_at=now() where id=a.id;
   return jsonb_build_object('success',true,'status','rejected');
 end if;
end;
$$;
revoke all on function public.admin_review_shop_owner_application(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.admin_review_shop_owner_application(uuid,boolean,text) to service_role;
