import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newestProducts, arrivalExpiresAt, ARRIVAL_VALIDITY_MS } from '../src/lib/newArrivals.js'
import { groupProducts } from '../src/lib/catalog.js'
test('new arrivals uses real dates, excludes unknown dates and limits selection', () => {
  const products = [{id:'old',created_at:'2026-01-01'},{id:'unknown'},{id:'new',created_at:'2026-12-17'},{id:'bad',created_at:'invalid'}]
  assert.deepEqual(newestProducts(products, Infinity, Date.parse('2026-12-17T12:00:00Z')).map(p=>p.id), ['new'])
  assert.equal(newestProducts(products,1,Date.parse('2026-12-17T12:00:00Z'))[0].id,'new')
  assert.equal(products[0].id,'old')
})
test('a newly added size updates the grouped garment arrival date without duplicating models', () => {
  const base={name:'Elite Tee Black',brand:'Elite',type:'REMERA',image:'/products/image1.webp',stock:2}
  const groups=groupProducts([{...base,id:'a',size:'S',created_at:'2026-01-01'},{...base,id:'b',size:'M',created_at:'2026-12-17'}])
  assert.equal(groups.length,1)
  assert.equal(newestProducts(groups,Infinity,Date.parse('2026-12-17T12:00:00Z'))[0].created_at,'2026-12-17')
})
test('arrivals expire after exactly 21 days and never include future dates', () => {
  const now = Date.parse('2026-12-17T12:00:00Z')
  const items = [{id:'boundary',created_at:new Date(now-ARRIVAL_VALIDITY_MS).toISOString()}, {id:'expired',created_at:new Date(now-ARRIVAL_VALIDITY_MS-1).toISOString()}, {id:'future',created_at:new Date(now+1).toISOString()}]
  assert.deepEqual(newestProducts(items,Infinity,now).map(p=>p.id), ['boundary'])
  assert.equal(arrivalExpiresAt(items[0]),now)
  assert.equal(newestProducts(items,Infinity,now+2).some(p=>p.id==='boundary'),false)
  assert.equal(arrivalExpiresAt({}),null)
})