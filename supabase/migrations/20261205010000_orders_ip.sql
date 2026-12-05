-- The IP each website order came from, so /api/orders/create can limit how
-- many orders one phone or one connection places per hour (stops spam that
-- would flood the shop's Telegram).

alter table private.orders add column if not exists ip text;

create index if not exists orders_phone_created_idx on private.orders(phone, created_at desc);
create index if not exists orders_ip_created_idx on private.orders(ip, created_at desc);
