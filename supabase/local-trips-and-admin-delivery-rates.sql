-- KSHETRA27: local trip support and service-only delivery-rate administration.
alter table public.trips drop constraint if exists trips_different_areas;

create or replace function public.admin_list_delivery_rates()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'NOT_AUTHORIZED';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'pickup_area', r.pickup_area,
      'delivery_area', r.delivery_area,
      'delivery_fee_paise', r.delivery_fee_paise,
      'is_enabled', r.is_enabled,
      'updated_at', r.updated_at
    ) order by r.pickup_area, r.delivery_area)
    from private.delivery_rates r
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_set_delivery_rate(
  p_pickup_area text,
  p_delivery_area text,
  p_delivery_fee_paise integer,
  p_is_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_pickup_area not in ('Allagadda','Ahobilam')
     or p_delivery_area not in ('Allagadda','Ahobilam')
     or p_delivery_fee_paise is null
     or p_delivery_fee_paise < 0
     or p_delivery_fee_paise > 500000
     or p_is_enabled is null then
    raise exception 'INVALID_DELIVERY_RATE';
  end if;

  insert into private.delivery_rates (
    pickup_area, delivery_area, delivery_fee_paise, is_enabled, updated_at
  ) values (
    p_pickup_area, p_delivery_area, p_delivery_fee_paise, p_is_enabled, now()
  )
  on conflict (pickup_area, delivery_area) do update
    set delivery_fee_paise = excluded.delivery_fee_paise,
        is_enabled = excluded.is_enabled,
        updated_at = now()
  returning jsonb_build_object(
    'pickup_area', pickup_area,
    'delivery_area', delivery_area,
    'delivery_fee_paise', delivery_fee_paise,
    'is_enabled', is_enabled,
    'updated_at', updated_at
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_list_delivery_rates() from public, anon, authenticated;
revoke all on function public.admin_set_delivery_rate(text,text,integer,boolean) from public, anon, authenticated;
grant execute on function public.admin_list_delivery_rates() to service_role;
grant execute on function public.admin_set_delivery_rate(text,text,integer,boolean) to service_role;
