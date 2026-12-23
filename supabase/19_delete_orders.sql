-- =====================================================================
-- 19_delete_orders.sql — owners can delete CANCELLED orders (test orders)
--
-- Run AFTER 01–18. Supabase → SQL Editor → New query → paste all of this
-- file → Run. Safe to run again (it only replaces the function below).
--
-- delete_cancelled_orders(ids, confirm, dry_run)
--   The only way to delete an order. It runs as the database's owner
--   ("security definer") and checks for itself that:
--     - the caller is signed in and is an OWNER (public.is_admin()):
--       staff, customers and visitors are refused, even through the API;
--     - every order exists and is CANCELLED;
--     - "confirm" is what the dashboard asks the owner to type:
--       the order number for one order (CUR-0003), or
--       "DELETE 3 ORDERS" for several (at most 50 at once).
--   Then, for each order, in one go (all or nothing):
--     - stock that is still taken off for it goes back (normally a
--       cancelled order already gave it back);
--     - a line in the activity log: the order number, total, customer,
--       who deleted it and when;
--     - the order is deleted, and with it everything linked to it: private
--       note, timeline, card payments, costs (all "on delete cascade"),
--       the "already emailed" marks of 18, and the payment-slip records.
--       Promo code use is counted from the orders, so it goes down by
--       itself.
--   Payment-slip FILES are removed by the dashboard through Supabase
--   Storage (Supabase doesn't let SQL delete stored files): with
--   dry_run = true the function checks everything, changes nothing and
--   lists the slip files; the dashboard removes those, then calls again.
--   The answer lists any slip file still there, so the dashboard can
--   remove it.
--
-- Orders still can't be deleted any other way: there is no delete rule
-- on the orders table for anyone.
-- =====================================================================

do $$
begin
  if to_regprocedure('public.activity_add(text, text, text, text, text, jsonb)') is null
     or to_regprocedure('public.apply_order_stock(jsonb, integer)') is null then
    raise exception 'Run 01–17 first (this needs apply_order_stock from 05 and the activity log from 17).';
  end if;
end;
$$;

create or replace function public.delete_cancelled_orders(p_ids uuid[], p_confirm text, p_dry_run boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  max_at_once constant integer := 50;
  ids       uuid[];
  n         integer;
  expected  text;
  typed     text := upper(btrim(regexp_replace(coalesce(p_confirm, ''), '\s+', ' ', 'g')));
  o         public.orders;
  bad       text;
  tokens    text[];
  slips     text[] := '{}';
  left_over text[] := '{}';
  gone      jsonb := '[]'::jsonb;
  returned  boolean;
begin
  -- 1. only an owner
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an owner can delete orders.' using errcode = '42501';
  end if;

  -- 2. which orders
  select array_agg(distinct x) into ids from unnest(coalesce(p_ids, '{}')) x where x is not null;
  n := coalesce(array_length(ids, 1), 0);
  if n = 0 then
    raise exception 'Choose at least one order to delete.' using errcode = 'CUDEL';
  end if;
  if n > max_at_once then
    raise exception 'Delete at most % orders at once.', max_at_once using errcode = 'CUDEL';
  end if;

  -- locked until the end, so nobody changes them meanwhile
  perform 1 from public.orders where id = any (ids) for update;
  if (select count(*) from public.orders where id = any (ids)) <> n then
    raise exception 'An order you chose isn''t there any more (it may have been deleted already). Reload the orders and try again.' using errcode = 'CUDEL';
  end if;
  select string_agg(order_number, ', ' order by order_number) into bad
    from public.orders where id = any (ids) and status <> 'cancelled';
  if bad is not null then
    raise exception 'Only cancelled orders can be deleted. Not cancelled: %.', bad using errcode = 'CUDEL';
  end if;

  -- 3. the typed confirmation
  if n = 1 then
    select upper(order_number) into expected from public.orders where id = ids[1];
  else
    expected := 'DELETE ' || n || ' ORDERS';
  end if;
  if typed <> expected then
    raise exception 'To confirm, type %.', expected using errcode = 'CUDEL';
  end if;

  -- 4. their payment-slip files (named "<the order's private code>/<file>")
  select array_agg(public_token::text) into tokens from public.orders where id = any (ids);
  if to_regclass('storage.objects') is not null then
    select coalesce(array_agg(s.name order by s.name), '{}') into slips
      from storage.objects s
     where s.bucket_id = 'payment-slips' and split_part(s.name, '/', 1) = any (tokens);
  end if;

  if p_dry_run then
    return jsonb_build_object(
      'dry_run', true,
      'orders', (select jsonb_agg(jsonb_build_object('id', id, 'order_number', order_number, 'total', total) order by order_number)
                   from public.orders where id = any (ids)),
      'slips', to_jsonb(slips));
  end if;

  -- 5. each order: stock back, a line in the log
  for o in select * from public.orders where id = any (ids) order by order_number loop
    returned := false;
    if o.stock_deducted then
      perform public.apply_order_stock(o.items, 1);
      returned := true;
    end if;
    perform public.activity_add('order', 'deleted', o.id::text, o.order_number,
      'Deleted cancelled order ' || o.order_number || ' (' || public.activity_lkr(o.total) || ', ' || o.customer_name || ')'
        || case when returned then '. Its pieces went back on the stock counts' else '' end,
      jsonb_build_object('order_number', o.order_number, 'total', o.total, 'customer_name', o.customer_name,
                         'placed_at', o.created_at, 'source', o.source, 'promo_code', o.promo_code,
                         'stock_returned', returned,
                         'slips', (select count(*) from unnest(slips) f where split_part(f, '/', 1) = o.public_token::text)));
    gone := gone || jsonb_build_object('id', o.id, 'order_number', o.order_number, 'total', o.total);
  end loop;

  -- 6. the "already emailed" marks (18), if there
  if to_regclass('public.notify_sent') is not null then
    execute 'delete from public.notify_sent where kind in (''order-email'', ''order-push'') and key = any ($1)'
      using (select array_agg(x::text) from unnest(ids) x);
  end if;

  -- 7. slip records still there (normally the dashboard removed the files first).
  --    Newer Supabase refuses this from SQL; then the dashboard removes them.
  if array_length(slips, 1) > 0 then
    begin
      perform set_config('storage.allow_delete_query', 'true', true);
      delete from storage.objects where bucket_id = 'payment-slips' and name = any (slips);
    exception when others then
      null;
    end;
    select coalesce(array_agg(s.name), '{}') into left_over
      from storage.objects s where s.bucket_id = 'payment-slips' and s.name = any (slips);
  end if;

  -- 8. the orders, and everything linked to them (on delete cascade)
  delete from public.orders where id = any (ids);

  return jsonb_build_object('deleted', gone, 'slips_left', to_jsonb(left_over));
end;
$$;

revoke all on function public.delete_cancelled_orders(uuid[], text, boolean) from public, anon;
grant execute on function public.delete_cancelled_orders(uuid[], text, boolean) to authenticated;   -- it checks for an owner itself

-- for the check below: called with nobody signed in, it must refuse
create or replace function public.delete_orders_refuses_strangers()
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  saved text := current_setting('request.jwt.claim.sub', true);
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.delete_cancelled_orders(array[gen_random_uuid()], 'DELETE 1 ORDERS');
  perform set_config('request.jwt.claim.sub', coalesce(saved, ''), true);
  return false;
exception when others then
  perform set_config('request.jwt.claim.sub', coalesce(saved, ''), true);
  return sqlstate = '42501';
end;
$$;
revoke all on function public.delete_orders_refuses_strangers() from public, anon, authenticated;

notify pgrst, 'reload schema';


-- =====================================================================
-- CHECK: one row, every column true.
-- =====================================================================
select
  exists (select 1 from pg_proc where oid = to_regprocedure('public.delete_cancelled_orders(uuid[], text, boolean)') and prosecdef) as delete_function_ready,
  not has_function_privilege('anon', 'public.delete_cancelled_orders(uuid[], text, boolean)', 'EXECUTE')                      as visitors_cant_call_it,
  (select position('public.is_admin()' in d) > 0 and position('is_team(' in d) = 0 and position('is_staff(' in d) = 0
          and position('<> ''cancelled''' in d) > 0
     from (select pg_get_functiondef('public.delete_cancelled_orders(uuid[], text, boolean)'::regprocedure) d) x)               as owners_and_cancelled_only,
  public.delete_orders_refuses_strangers()                                                                                     as refuses_when_not_signed_in,
  not has_table_privilege('authenticated', 'public.orders', 'DELETE') and not has_table_privilege('anon', 'public.orders', 'DELETE')
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'orders' and cmd in ('DELETE', 'ALL')) as no_other_way_to_delete,
  (select bool_and(confdeltype = 'c') from pg_constraint where contype = 'f' and confrelid = 'public.orders'::regclass)       as linked_rows_go_too,
  (select count(*) >= 4 from pg_constraint where contype = 'f' and confrelid = 'public.orders'::regclass)                   as notes_timeline_payments_costs_linked,
  position('activity_add(''order'', ''deleted''' in pg_get_functiondef('public.delete_cancelled_orders(uuid[], text, boolean)'::regprocedure)) > 0 as deletions_logged;
