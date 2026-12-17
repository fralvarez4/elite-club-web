begin;
alter table public.products add column stock integer not null default 0 check(stock>=0);
alter table public.orders add column stock_committed boolean not null default false;
create or replace function elite_security.mutate_product(p_operation text, p_product jsonb, p_id text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_retry integer;
  v_key text;
  v_product public.products%rowtype;
  v_number numeric;
begin
  perform elite_security.actor(true);
  v_retry := elite_security.consume(case when p_operation = 'delete' then 'admin_delete' else 'admin_write' end);
  if v_retry > 0 then return elite_security.failure(429, v_retry); end if;
  begin
    if p_operation not in ('create','update','delete') or p_operation is null then
      raise exception using errcode = 'PT400';
    end if;
    if p_operation <> 'create' and (nullif(btrim(p_id),'') is null or length(p_id) > 200) then
      raise exception using errcode = 'PT400';
    end if;
    if p_operation <> 'delete' then
      if p_product is null or jsonb_typeof(p_product) <> 'object' or octet_length(p_product::text) > 16000 then
        raise exception using errcode = 'PT400';
      end if;
      if p_product - array['name','size','brand','type','image','sort_order','price','stock'] <> '{}'::jsonb then
        raise exception using errcode = 'PT400';
      end if;
      foreach v_key in array array['name','size','brand','type','image'] loop
        if jsonb_typeof(p_product->v_key) is distinct from 'string'
          or nullif(btrim(p_product->>v_key),'') is null
          or length(p_product->>v_key) > (case when v_key = 'image' then 2000 else 200 end) then
          raise exception using errcode = 'PT400';
        end if;
        p_product := jsonb_set(p_product, array[v_key], to_jsonb(btrim(p_product->>v_key)));
      end loop;
      if p_product->>'image' !~ '^/products/[a-zA-Z0-9_./% -]+$'
        and p_product->>'image' !~ '^https://' then raise exception using errcode = 'PT400'; end if;
      if jsonb_typeof(p_product->'price') is distinct from 'number'
        or jsonb_typeof(p_product->'sort_order') is distinct from 'number' then
        raise exception using errcode = 'PT400';
      end if;
      if jsonb_typeof(p_product->'stock') is distinct from 'number' or (p_product->>'stock')::numeric < 0 or (p_product->>'stock')::numeric > 2147483647 or (p_product->>'stock')::numeric <> trunc((p_product->>'stock')::numeric) then raise exception using errcode='PT400'; end if;
      v_number := (p_product->>'price')::numeric;
      if v_number <= 0 or v_number >= 'Infinity'::numeric then raise exception using errcode = 'PT400'; end if;
      v_number := (p_product->>'sort_order')::numeric;
      if v_number < 0 or v_number > 2147483647 or v_number <> trunc(v_number) then
        raise exception using errcode = 'PT400';
      end if;
      select * into v_product from jsonb_populate_record(null::public.products, p_product);
    end if;
    if p_operation = 'create' then
      insert into public.products(id,name,size,brand,type,image,sort_order,price,stock)
      values (gen_random_uuid()::text,v_product.name,v_product.size,v_product.brand,
        v_product.type,v_product.image,v_product.sort_order,v_product.price,v_product.stock) returning * into v_product;
    elsif p_operation = 'update' then
      update public.products set name=v_product.name, size=v_product.size, brand=v_product.brand,
        type=v_product.type, image=v_product.image, sort_order=v_product.sort_order, price=v_product.price, stock=v_product.stock
        where id=p_id returning * into v_product;
      if not found then raise exception using errcode = 'PT404'; end if;
    else
      update public.products set is_active=false where id=p_id returning * into v_product;
      if not found then raise exception using errcode = 'PT404'; end if;
      return jsonb_build_object('deactivated',v_product.id);
    end if;
    return to_jsonb(v_product);
  exception when others then return elite_security.business_failure(SQLSTATE);
  end;
end;
$$;
create or replace function elite_security.create_order_usd(p_items jsonb, p_delivery jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_user_id uuid := auth.uid();
  v_item jsonb;
  v_product_id text;
  v_quantity numeric;
  v_price_usd numeric; v_stock integer;
  v_price numeric;
  v_fx elite_security.exchange_rates%rowtype;
  v_subtotal numeric := 0;
  v_total numeric;
  v_seen text[] := array[]::text[];
  v_items jsonb := '[]'::jsonb;
  v_order public.orders%rowtype;
  v_delivery public.order_delivery%rowtype;
  v_option public.delivery_options%rowtype;
  v_field text;
  v_value jsonb;
  v_limit integer;
begin
  if v_user_id is null or not exists (select 1 from auth.users where id = v_user_id) then
    raise exception using errcode = 'PT401', message = 'Unauthorized';
  end if;

  select * into v_fx from elite_security.exchange_rates
    where source = 'dolarapi_mep_venta' for share;
  if not found or v_fx.fetched_at < clock_timestamp() - interval '10 minutes'
    or v_fx.updated_at < clock_timestamp() - interval '24 hours' then
    raise exception using errcode = 'PT503', message = 'Cotización no disponible.';
  end if;

  if p_delivery is null or jsonb_typeof(p_delivery) <> 'object'
    or octet_length(p_delivery::text) > 16384 then
    raise exception using errcode = 'PT400', message = 'Entrega inválida.';
  end if;
  if jsonb_typeof(p_delivery -> 'method') is distinct from 'string'
    or (p_delivery ->> 'method') not in ('shipping', 'pickup') then
    raise exception using errcode = 'PT400', message = 'Método de entrega inválido.';
  end if;

  -- Lista estricta: nunca acepta costos, importes ni datos del punto de retiro.
  for v_field, v_value in select key, value from jsonb_each(p_delivery)
  loop
    v_limit := case v_field
      when 'method' then 8 when 'first_name' then 100 when 'last_name' then 100
      when 'phone' then 50 when 'street' then 200 when 'street_number' then 30
      when 'apartment' then 100 when 'postal_code' then 20 when 'city' then 100
      when 'province' then 100 when 'instructions' then 1000 else null end;
    if v_limit is null or jsonb_typeof(v_value) not in ('string', 'null')
      or length(p_delivery ->> v_field) > v_limit then
      raise exception using errcode = 'PT400', message = 'Campo de entrega inválido.';
    end if;
    if p_delivery ->> 'method' = 'pickup'
      and v_field not in ('method', 'first_name', 'last_name', 'phone') then
      raise exception using errcode = 'PT400', message = 'Retiro no acepta dirección del cliente.';
    end if;
    p_delivery := jsonb_set(p_delivery, array[v_field],
      coalesce(to_jsonb(nullif(btrim(p_delivery ->> v_field), '')), 'null'::jsonb));
  end loop;
  select * into v_delivery
    from jsonb_populate_record(null::public.order_delivery, p_delivery);
  if v_delivery.first_name is null or v_delivery.last_name is null or v_delivery.phone is null
    or (v_delivery.method = 'shipping' and num_nonnulls(v_delivery.street,
      v_delivery.street_number, v_delivery.postal_code, v_delivery.city, v_delivery.province) <> 5) then
    raise exception using errcode = 'PT400', message = 'Completá los datos obligatorios de entrega.';
  end if;

  -- Mantiene configuración y tarifa estables durante toda la transacción.
  select * into v_option from public.delivery_options
    where method = v_delivery.method and enabled for share;
  if not found then
    raise exception using errcode = 'PT409', message = 'Método de entrega no disponible.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception using errcode = 'PT400', message = 'items debe ser un arreglo.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 or octet_length(p_items::text) > 16384 then
    raise exception using errcode = 'PT400', message = 'El pedido debe contener entre 1 y 100 ítems.';
  end if;
  -- Bloqueo en orden estable; conserva las validaciones de la migración 005.
  for v_item in select value from jsonb_array_elements(p_items) order by value ->> 'product_id'
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception using errcode = 'PT400', message = 'Ítem inválido.';
    end if;
    if (v_item - 'product_id' - 'quantity') <> '{}'::jsonb
      or jsonb_typeof(v_item -> 'product_id') is distinct from 'string'
      or jsonb_typeof(v_item -> 'quantity') is distinct from 'number' then
      raise exception using errcode = 'PT400', message = 'Cada ítem acepta únicamente product_id y quantity.';
    end if;
    v_product_id := v_item ->> 'product_id';
    v_quantity := (v_item ->> 'quantity')::numeric;
    if length(btrim(v_product_id)) = 0 or length(v_product_id) > 200
      or v_quantity < 1 or v_quantity > 99 or v_quantity <> trunc(v_quantity) then
      raise exception using errcode = 'PT400', message = 'Producto o cantidad inválidos.';
    end if;
    if v_product_id = any(v_seen) then
      raise exception using errcode = 'PT400', message = 'No repitas product_id.';
    end if;
    v_seen := array_append(v_seen, v_product_id);
    select p.price,p.stock into v_price_usd,v_stock from public.products p where p.id = v_product_id and p.is_active for share;
    if not found then
      raise exception using errcode = 'PT400', message = 'Uno de los productos no existe.';
    end if;
    if v_price_usd is null or v_price_usd <= 0 or v_price_usd >= 'Infinity'::numeric
      or v_price_usd > 9999999999.99 or v_price_usd <> round(v_price_usd, 2) then
      raise exception using errcode = 'PT409', message = 'Uno de los productos no tiene un precio válido.';
    end if;
    if v_quantity > v_stock then raise exception using errcode='PT409', message='Stock insuficiente.'; end if;
    v_price := round(v_price_usd * v_fx.rate, 2);
    if v_price <= 0 or v_price > 9999999999.99 then
      raise exception using errcode = 'PT409', message = 'Precio convertido fuera de rango.';
    end if;
    v_subtotal := v_subtotal + v_price * v_quantity;
    if v_subtotal + v_option.cost > 9999999999.99 then
      raise exception using errcode = 'PT409', message = 'El total supera el importe permitido.';
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id, 'quantity', v_quantity::integer,
      'unit_price', v_price, 'unit_price_usd', v_price_usd));
  end loop;

  v_total := v_subtotal + v_option.cost;
  insert into public.orders(user_id, status, subtotal, shipping_cost, total,
    pricing_version, fx_rate, fx_source, fx_date, fx_fetched_at)
    values (v_user_id, 'pending', v_subtotal, v_option.cost, v_total,
      'usd_mep_v1', v_fx.rate, v_fx.source, v_fx.updated_at, v_fx.fetched_at) returning * into v_order;
  insert into public.order_items(order_id, product_id, quantity, unit_price, unit_price_usd)
    select v_order.id, i.product_id, i.quantity, i.unit_price, i.unit_price_usd
    from jsonb_to_recordset(v_items) as i(product_id text, quantity integer,
      unit_price numeric, unit_price_usd numeric);
  insert into public.order_delivery(
    order_id, method, first_name, last_name, phone, street, street_number,
    apartment, postal_code, city, province, instructions,
    pickup_name, pickup_address, pickup_hours, pickup_contact
  ) values (
    v_order.id, v_delivery.method, v_delivery.first_name, v_delivery.last_name,
    v_delivery.phone, v_delivery.street, v_delivery.street_number,
    v_delivery.apartment, v_delivery.postal_code, v_delivery.city,
    v_delivery.province, v_delivery.instructions,
    v_option.pickup_name, v_option.pickup_address, v_option.pickup_hours, v_option.pickup_contact
  ) returning * into v_delivery;

  -- Verifica los importes contra los ítems efectivamente almacenados.
  if v_order.subtotal <> (select sum(quantity * unit_price)
      from public.order_items where order_id = v_order.id)
    or v_order.total <> v_order.subtotal + v_order.shipping_cost then
    raise exception using errcode = 'PT409', message = 'Los importes del pedido no coinciden.';
  end if;
  return to_jsonb(v_order) || jsonb_build_object(
    'order_delivery', to_jsonb(v_delivery),
    'order_items', (select jsonb_agg(to_jsonb(i) order by i.product_id)
      from public.order_items i where i.order_id = v_order.id));
end;
$$;
create function public.elite_confirm_order_stock(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare v_order public.orders%rowtype; v_item record; v_stock integer; v_active boolean;
begin
  if auth.uid() is null then raise exception using errcode='PT401'; end if;
  select * into v_order from public.orders where id=p_order_id and user_id=auth.uid() for update;
  if not found then raise exception using errcode='PT404'; end if;
  if v_order.status <> 'pending' then raise exception using errcode='PT409'; end if;
  if v_order.stock_committed then return jsonb_build_object('confirmed',true); end if;
  if not exists(select 1 from public.order_items where order_id=p_order_id) then raise exception using errcode='PT409'; end if;
  for v_item in select product_id,quantity from public.order_items where order_id=p_order_id order by product_id loop
    select stock,is_active into v_stock,v_active from public.products where id=v_item.product_id for update;
    if not found or not v_active or v_stock < v_item.quantity then raise exception using errcode='PT409',message='Stock insuficiente.'; end if;
    update public.products set stock=stock-v_item.quantity where id=v_item.product_id;
  end loop;
  update public.orders set stock_committed=true where id=p_order_id;
  return jsonb_build_object('confirmed',true);
end;
$$;
revoke all on function public.elite_confirm_order_stock(uuid) from public,anon;
grant execute on function public.elite_confirm_order_stock(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
