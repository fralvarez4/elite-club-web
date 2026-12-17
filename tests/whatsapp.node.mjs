import { test } from 'node:test'
import assert from 'node:assert/strict'
import { whatsappUrl, orderMessage } from '../src/lib/whatsapp.js'
import { POST } from '../app/api/v1/checkout/route.js'
test('inquiries and orders use the same number and safely encode messages', () => {
  const message = 'Hola & gracias\nPedido #1'
  const url = new URL(whatsappUrl(message))
  assert.equal(url.pathname, '/5491127124356')
  assert.equal(url.searchParams.get('text'), message)
})
test('order message omits the internal ID and keeps variants, delivery and ARS total', () => {
  const message = orderMessage({ id: 'order-123', total: '45000' }, [{ product: { name: 'Hoodie', size: 'M', color: 'Negro' }, quantity: 2 }], { method: 'shipping', first_name: 'Ana', last_name: 'Pérez', phone: '123', street: 'Mitre', street_number: '50', postal_code: '1000', city: 'CABA', province: 'Buenos Aires' })
  assert.equal(message.includes('order-123'), false)
  for (const text of ['2 × Hoodie', 'Talle M', 'Negro', 'ARS 45000', 'Mitre 50', 'todavía no está pagado']) assert.ok(message.includes(text))
})
test('online payments are disabled for direct API calls too', async () => {
  const response = await POST()
  assert.equal(response.status, 410)
  assert.match((await response.json()).error, /deshabilitado/)
})
