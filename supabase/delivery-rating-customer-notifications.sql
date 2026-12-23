-- Notify the customer in the existing in-app notification centre when an admin
-- creates a feedback review or changes its status. Admin response drafts remain internal.
create or replace function private.notify_customer_delivery_rating_review()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_order_id uuid;
  v_parcel_id uuid;
  v_related_type text;
  v_related_id uuid;
  v_title text;
  v_message text;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  select customer_id, order_id, parcel_id
    into v_customer_id, v_order_id, v_parcel_id
  from public.delivery_ratings
  where id = new.rating_id;

  if v_customer_id is null then return new; end if;

  if v_order_id is not null then
    v_related_type := 'grocery_order';
    v_related_id := v_order_id;
  else
    v_related_type := 'parcel';
    v_related_id := v_parcel_id;
  end if;

  v_title := 'Update on your delivery feedback';
  if new.status = 'open' then
    v_message := 'We received your feedback. Our team will review it.';
  elsif new.status = 'in_progress' then
    v_message := 'Our team is reviewing your delivery feedback.';
  elsif new.status = 'resolved' then
    v_message := 'Your delivery feedback has been reviewed and marked resolved. Thank you for helping us improve.';
  elsif new.status = 'dismissed' then
    v_message := 'Your delivery feedback review has been closed. Please contact support if you need further help.';
  else
    v_message := 'There is an update to your delivery feedback review.';
  end if;

  insert into public.customer_notifications
    (user_id, title, message, related_type, related_id, status, is_read)
  values
    (v_customer_id, v_title, v_message, v_related_type, v_related_id, new.status, false);

  return new;
end;
$$;

revoke all on function private.notify_customer_delivery_rating_review() from public, anon, authenticated;

drop trigger if exists delivery_rating_review_customer_notification on public.delivery_rating_reviews;
create trigger delivery_rating_review_customer_notification
after insert or update of status on public.delivery_rating_reviews
for each row execute function private.notify_customer_delivery_rating_review();
