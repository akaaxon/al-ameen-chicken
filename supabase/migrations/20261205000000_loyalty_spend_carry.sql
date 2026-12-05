-- Leftover dollars carry over between orders. With $5 = 1 point, a $3 order
-- then a $2 order earn 1 point; before, each order was floored on its own.
--   customers.spend_carry  dollars paid on confirmed orders not yet turned into a point
--   orders.spend_carried   how much this order changed spend_carry when confirmed
--                          (negative if it used up earlier carry), so cancel can undo it

alter table private.customers
  add column if not exists spend_carry numeric(10,2) not null default 0 check (spend_carry >= 0);
alter table private.orders
  add column if not exists spend_carried numeric(10,2) not null default 0;

-- ------------------------------------------------------------------
-- PLACE ORDER (creates the customer on first order)
-- ------------------------------------------------------------------
create or replace function private.place_order(
  p_phone        text,     -- E.164, validated by the API
  p_name         text,
  p_address      text,
  p_items        jsonb,    -- [{"product_id": uuid, "quantity": int}]
  p_prize_id     uuid,
  p_delivery_fee numeric
) returns private.orders
language plpgsql
security definer
set search_path = private, public
as $$
declare
  v_customer  private.customers;
  v_prize     private.prizes;
  v_free      private.products;
  v_items     jsonb;
  v_subtotal  numeric(10,2);
  v_requested integer;
  v_found     integer;
  v_delivery  numeric(10,2) := p_delivery_fee;
  v_discount  numeric(10,2) := 0;
  v_spent     integer := 0;
  v_earned    integer;
  v_rate      numeric;
  v_order     private.orders;
begin
  insert into private.customers (phone, name)
  values (p_phone, p_name)
  on conflict (phone) do update set name = excluded.name;

  -- Lock the customer row so two concurrent orders can't spend the same points.
  select * into v_customer from private.customers where phone = p_phone for update;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_cart';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where (e->>'quantity')::int is null or (e->>'quantity')::int not between 1 and 50
  ) then
    raise exception 'invalid_quantity';
  end if;

  with req as (
    select (e->>'product_id')::uuid as product_id, sum((e->>'quantity')::int) as quantity
    from jsonb_array_elements(p_items) e
    group by 1
  ),
  priced as (
    select p.id, p.name, p.price, r.quantity
    from req r
    join private.products p on p.id = r.product_id and p.is_available
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'product_id', id, 'name', name, 'price', price, 'quantity', quantity
    ) order by name), '[]'::jsonb),
    coalesce(sum(price * quantity), 0),
    count(*)
  into v_items, v_subtotal, v_found
  from priced;

  select count(distinct e->>'product_id') into v_requested from jsonb_array_elements(p_items) e;
  if v_found <> v_requested then raise exception 'item_unavailable'; end if;

  if p_prize_id is not null then
    select * into v_prize from private.prizes where id = p_prize_id and is_active;
    if not found then raise exception 'prize_unavailable'; end if;
    if v_customer.points < v_prize.points_required then raise exception 'not_enough_points'; end if;

    v_spent := v_prize.points_required;

    case v_prize.type
      when 'free_delivery' then
        v_delivery := 0;
      when 'discount_percent' then
        v_discount := round(v_subtotal * v_prize.discount_value / 100, 2);
      when 'discount_fixed' then
        v_discount := least(v_prize.discount_value, v_subtotal);
      when 'free_item' then
        select * into v_free from private.products where id = v_prize.product_id and is_available;
        if not found then raise exception 'prize_unavailable'; end if;
        v_items := v_items || jsonb_build_array(jsonb_build_object(
          'product_id', v_free.id, 'name', v_free.name, 'price', 0, 'quantity', 1, 'reward', true
        ));
    end case;
  end if;

  -- Estimate only (shown as "+N once confirmed"): confirm_order recomputes it
  -- from the carry at that moment, since other orders may be confirmed first.
  select dollars_per_point into v_rate from private.loyalty_settings;
  v_earned := floor((v_customer.spend_carry + v_subtotal - v_discount) / coalesce(v_rate, 1));

  insert into private.orders (
    customer_id, customer_name, phone, address, items,
    subtotal, delivery_fee, discount, total,
    prize_id, prize_snapshot, points_spent, points_earned
  ) values (
    v_customer.id, p_name, p_phone, p_address, v_items,
    v_subtotal, v_delivery, v_discount, v_subtotal - v_discount + v_delivery,
    v_prize.id, case when v_prize.id is null then null else to_jsonb(v_prize) end, v_spent, v_earned
  )
  returning * into v_order;

  -- Hold the reward's points right away so they can't be used twice.
  update private.customers set points = points - v_spent where id = v_customer.id;

  return v_order;
end;
$$;

-- ------------------------------------------------------------------
-- CONFIRM ORDER: earned points = (carry + amount paid) / rate, rest is carried
-- ------------------------------------------------------------------
create or replace function private.confirm_order(p_order_id uuid)
returns private.orders
language plpgsql
security definer
set search_path = private, public
as $$
declare
  v_order  private.orders;
  v_carry  numeric(10,2);
  v_paid   numeric(10,2);
  v_rate   numeric;
  v_earned integer;
begin
  select * into v_order from private.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if v_order.status <> 'pending' then raise exception 'order_not_pending'; end if;

  select spend_carry into v_carry from private.customers where id = v_order.customer_id for update;
  select coalesce(dollars_per_point, 1) into v_rate from private.loyalty_settings;

  v_paid   := v_order.subtotal - v_order.discount; -- delivery fee doesn't earn
  v_earned := floor((v_carry + v_paid) / v_rate);

  update private.orders
  set status = 'confirmed', confirmed_at = now(),
      points_earned = v_earned,
      spend_carried = v_paid - v_earned * v_rate
  where id = p_order_id
  returning * into v_order;

  update private.customers
  set points = points + v_earned,
      spend_carry = v_carry + v_order.spend_carried
  where id = v_order.customer_id;

  return v_order;
end;
$$;

-- ------------------------------------------------------------------
-- CANCEL ORDER: return held reward points; if it was confirmed, take back
-- its earned points and its carry. A negative carry (a later order already
-- used this order's dollars) is settled by taking back more points.
-- ------------------------------------------------------------------
create or replace function private.cancel_order(p_order_id uuid)
returns private.orders
language plpgsql
security definer
set search_path = private, public
as $$
declare
  v_order    private.orders;
  v_customer private.customers;
  v_rate     numeric;
  v_points   integer;
  v_carry    numeric(10,2);
  v_owed     integer;
begin
  select * into v_order from private.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  if v_order.status = 'cancelled' then raise exception 'order_already_cancelled'; end if;

  select * into v_customer from private.customers where id = v_order.customer_id for update;
  v_points := v_customer.points + v_order.points_spent;
  v_carry  := v_customer.spend_carry;

  -- Only a confirmed order has credited points and carry
  if v_order.status <> 'pending' then
    select coalesce(dollars_per_point, 1) into v_rate from private.loyalty_settings;
    v_points := v_points - v_order.points_earned;
    v_carry  := v_carry - v_order.spend_carried;
    if v_carry < 0 then
      v_owed   := ceil(-v_carry / v_rate);
      v_points := v_points - v_owed;
      v_carry  := v_carry + v_owed * v_rate;
    end if;
  end if;

  update private.orders
  set status = 'cancelled', cancelled_at = now()
  where id = p_order_id
  returning * into v_order;

  -- Never below 0 if the points were already spent on a reward
  update private.customers
  set points = greatest(v_points, 0), spend_carry = v_carry
  where id = v_order.customer_id;

  return v_order;
end;
$$;
