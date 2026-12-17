import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('deactivation preserves product and historical orders, rejects future orders and keeps edits inactive', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create function auth.role() returns text language sql as $$ select 'service_role'::text $$;
      create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      grant usage on schema auth to anon, authenticated;`)
    for (const file of ['001_products.sql','002_profiles.sql','003_products_admin.sql','004_orders.sql','005_create_order.sql','006_order_delivery.sql','007_products_price.sql','008_rate_limiting.sql','012_usd_base_ars_orders.sql','013_product_inactive.sql','014_product_reactivate.sql']) {
      await db.exec(readFileSync(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    }
    const id = '11111111-1111-4111-8111-111111111111'
    await db.query('insert into auth.users values ($1,$2)', [id, {}])
    await db.query("update profiles set role='admin' where user_id=$1", [id])
    await db.exec("insert into products(id,name,size,brand,type,image,sort_order,price) values ('a','Hoodie','M','Elite','HOODIE','/products/a.webp',1,40)")
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.exec("select public.elite_store_mep_rate(1000,clock_timestamp(),clock_timestamp())")
    const items = JSON.stringify([{ product_id: 'a', quantity: 1 }])
    const delivery = JSON.stringify({ method: 'pickup', first_name: 'Ana', last_name: 'Perez', phone: '123' })
    const created = (await db.query('select public.elite_create_order($1::jsonb,$2::jsonb) as value', [items, delivery])).rows[0].value
    assert.ok(created.id, JSON.stringify(created))
    const removed = (await db.query("select public.elite_admin_deactivate_product('a') as value")).rows[0].value
    assert.equal(removed.deactivated, 'a')
    const product = (await db.query("select * from products where id='a'")).rows[0]
    assert.equal(product.is_active, false)
    assert.equal(product.name, 'Hoodie')
    assert.equal((await db.query('select count(*)::integer as n from order_items where order_id=$1', [created.id])).rows[0].n, 1)
    const rejected = (await db.query('select public.elite_create_order($1::jsonb,$2::jsonb) as value', [items, delivery])).rows[0].value
    assert.equal(rejected.code, 'PT400')
    const update = { name: 'Updated hoodie', size: 'M', brand: 'Elite', type: 'HOODIE', image: '/products/a.webp', sort_order: 1, price: 45 }
    const edited = (await db.query("select public.elite_admin_update_product('a',$1::jsonb) as value", [JSON.stringify(update)])).rows[0].value
    assert.equal(edited.is_active, false)
    const activated = (await db.query("select public.elite_admin_activate_product('a') as value")).rows[0].value
    assert.equal(activated.is_active, true)
    assert.equal(activated.id, 'a')
    assert.equal(Number(activated.price), 45)
    const resumed = (await db.query('select public.elite_create_order($1::jsonb,$2::jsonb) as value', [items, delivery])).rows[0].value
    assert.ok(resumed.id, JSON.stringify(resumed))
    assert.equal((await db.query('select count(*)::integer as n from order_items where order_id=$1', [created.id])).rows[0].n, 1)
  } finally { await db.close() }
})