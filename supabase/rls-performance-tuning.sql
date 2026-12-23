-- Consolidate overlapping SELECT policies while preserving the same row visibility.
-- Applied to Supabase project lxkoianiwbmuflpmcsrs.

drop policy if exists active_shops_public_read on public.shops;
drop policy if exists owner_read_own_shops on public.shops;
create policy shops_catalogue_or_owner_read on public.shops
  for select to anon, authenticated
  using (is_active = true or owner_id = (select auth.uid()));

drop policy if exists available_products_public_read on public.products;
drop policy if exists owner_manage_products on public.products;
create policy products_catalogue_or_owner_read on public.products
  for select to anon, authenticated
  using (
    (is_available = true and exists (
      select 1 from public.shops s where s.id = shop_id and s.is_active = true
    ))
    or exists (
      select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owner_insert_products on public.products
  for insert to authenticated
  with check (exists (
    select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid())
  ));
create policy owner_update_products on public.products
  for update to authenticated
  using (exists (
    select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid())
  ));
create policy owner_delete_products on public.products
  for delete to authenticated
  using (exists (
    select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid())
  ));

drop policy if exists customer_read_own_orders on public.orders;
drop policy if exists shop_owner_read_orders on public.orders;
drop policy if exists rider_read_assigned_orders on public.orders;
create policy orders_visible_to_participant on public.orders
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid()))
    or exists (select 1 from public.trips t where t.id = trip_id and t.rider_id = (select auth.uid()))
  );

drop policy if exists customer_read_own_order_items on public.order_items;
drop policy if exists shop_owner_read_order_items on public.order_items;
drop policy if exists rider_read_assigned_order_items on public.order_items;
create policy order_items_visible_to_participant on public.order_items
  for select to authenticated
  using (
    exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid()))
    or exists (
      select 1 from public.orders o join public.shops s on s.id = o.shop_id
      where o.id = order_id and s.owner_id = (select auth.uid())
    )
    or exists (
      select 1 from public.orders o join public.trips t on t.id = o.trip_id
      where o.id = order_id and t.rider_id = (select auth.uid())
    )
  );

drop policy if exists customer_read_trip_assignments on public.trip_assignments;
drop policy if exists rider_read_trip_assignments on public.trip_assignments;
create policy trip_assignments_visible_to_participant on public.trip_assignments
  for select to authenticated
  using (
    exists (select 1 from public.orders o where o.id = order_id and o.customer_id = (select auth.uid()))
    or exists (select 1 from public.trips t where t.id = trip_id and t.rider_id = (select auth.uid()))
  );
