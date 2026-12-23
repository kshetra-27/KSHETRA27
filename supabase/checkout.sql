-- KSHETRA27 grocery checkout backend.
-- Applied to Supabase project lxkoianiwbmuflpmcsrs.
-- Delivery rates intentionally start disabled until business pricing is approved.

create table if not exists private.delivery_rates (
  pickup_area text not null check (pickup_area in ('Allagadda','Ahobilam')),
  delivery_area text not null check (delivery_area in ('Allagadda','Ahobilam')),
  delivery_fee_paise integer not null default 0 check (delivery_fee_paise >= 0),
  is_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (pickup_area, delivery_area)
);

insert into private.delivery_rates (pickup_area, delivery_area, delivery_fee_paise, is_enabled)
values
  ('Allagadda','Allagadda',0,false),
  ('Ahobilam','Ahobilam',0,false),
  ('Allagadda','Ahobilam',0,false),
  ('Ahobilam','Allagadda',0,false)
on conflict (pickup_area, delivery_area) do nothing;

revoke all on private.delivery_rates from public, anon, authenticated;

create or replace function public.create_grocery_order(
  p_customer_id uuid,
  p_shop_id uuid,
  p_items jsonb,
  p_delivery_area text,
  p_delivery_address text,
  p_customer_phone text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_area text;
  v_fee integer;
  v_subtotal bigint := 0;
  v_total bigint;
  v_order_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_product record;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'NOT_AUTHORIZED';
  end if;
  if p_customer_id is null or p_shop_id is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 30
     or p_delivery_area not in ('Allagadda','Ahobilam')
     or length(trim(coalesce(p_delivery_address,''))) < 5
     or length(trim(coalesce(p_customer_phone,''))) < 8 then
    raise exception 'INVALID_ORDER_DETAILS';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_customer_id and p.role = 'customer'
  ) then
    raise exception 'CUSTOMER_ACCOUNT_REQUIRED';
  end if;

  select s.area into v_shop_area
  from public.shops s
  where s.id = p_shop_id and s.is_active = true;

  if v_shop_area is null then
    raise exception 'SHOP_NOT_AVAILABLE';
  end if;

  select r.delivery_fee_paise into v_fee
  from private.delivery_rates r
  where r.pickup_area = v_shop_area
    and r.delivery_area = p_delivery_area
    and r.is_enabled = true;

  if v_fee is null then
    raise exception 'DELIVERY_RATE_NOT_CONFIGURED';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 20 then
      raise exception 'INVALID_ITEM_QUANTITY';
    end if;

    select pr.id, pr.name, pr.unit, pr.price_paise, pr.stock_quantity
    into v_product
    from public.products pr
    where pr.id = v_product_id
      and pr.shop_id = p_shop_id
      and pr.is_available = true
    for update;

    if not found or v_product.stock_quantity < v_qty then
      raise exception 'PRODUCT_UNAVAILABLE_OR_INSUFFICIENT_STOCK';
    end if;

    update public.products
      set stock_quantity = stock_quantity - v_qty
    where id = v_product_id;

    v_subtotal := v_subtotal + (v_product.price_paise::bigint * v_qty);
  end loop;

  if v_subtotal > 2147483647 or (v_subtotal + v_fee) > 2147483647 then
    raise exception 'ORDER_VALUE_TOO_HIGH';
  end if;
  v_total := v_subtotal + v_fee;

  insert into public.orders (
    customer_id, shop_id, order_type, status,
    pickup_area, delivery_area, delivery_address, customer_phone,
    subtotal_paise, delivery_fee_paise, total_paise, payment_status, notes
  )
  values (
    p_customer_id, p_shop_id, 'grocery', 'placed',
    v_shop_area, p_delivery_area, trim(p_delivery_address), trim(p_customer_phone),
    v_subtotal::integer, v_fee, v_total::integer, 'pending', nullif(trim(coalesce(p_notes,'')),'')
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;

    select pr.id, pr.name, pr.unit, pr.price_paise
    into v_product
    from public.products pr
    where pr.id = v_product_id and pr.shop_id = p_shop_id;

    insert into public.order_items (
      order_id, product_id, item_name, unit, quantity, unit_price_paise
    )
    values (
      v_order_id, v_product.id, v_product.name, v_product.unit, v_qty, v_product.price_paise
    );
  end loop;

  return jsonb_build_object(
    'order_id', v_order_id,
    'subtotal_paise', v_subtotal,
    'delivery_fee_paise', v_fee,
    'total_paise', v_total,
    'status', 'placed'
  );
end;
$$;

revoke all on function public.create_grocery_order(uuid,uuid,jsonb,text,text,text,text) from public, anon, authenticated;
grant execute on function public.create_grocery_order(uuid,uuid,jsonb,text,text,text,text) to service_role;
