'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { deliverySchema } from '../lib/delivery'
import AuthForm from './AuthForm'
import { orderMessage, whatsappUrl } from '../lib/whatsapp'

const money = value => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(value)
const dollars = value => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD' }).format(value)
const contact = [['first_name', 'Nombre', 100], ['last_name', 'Apellido', 100], ['phone', 'Teléfono', 50]]
const address = [['street', 'Calle', 200], ['street_number', 'Número', 30], ['apartment', 'Piso / departamento (opcional)', 100], ['postal_code', 'Código postal', 20], ['city', 'Ciudad', 100], ['province', 'Provincia', 100], ['instructions', 'Indicaciones (opcional)', 1000]]

async function jsonRequest(url, body) {
  const response = await fetch(url, { method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'No se pudo completar la operación.')
  return data
}

export default function CheckoutFlow({ items, onBack, onBusy }) {
  const { user, profile } = useAuth()
  const [options, setOptions] = useState(null)
  const [load, setLoad] = useState(0)
  const [method, setMethod] = useState('shipping')
  const [delivery, setDelivery] = useState(null)
  const [order, setOrder] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const lock = useRef(false)
  const [draft, setDraft] = useState({})
  const [values, setValues] = useState({})
  const [fieldErrors, setFieldErrors] = useState({})
  useEffect(() => {
    let active = true
    jsonRequest('/api/v1/delivery-options').then(data => {
      if (active) { setOptions(data.options); setError('') }
    }).catch(() => { if (active) setError('No se pudieron cargar las opciones de entrega. Verificá que la migración 006 esté aplicada.') })
    return () => { active = false }
  }, [load])
  const option = options?.find(value => value.method === (delivery?.method || method))
  const validPrices = items.length > 0 && items.every(({ product, quantity }) => Number.isFinite(Number(product.price)) && Number(product.price) > 0 && Number.isInteger(quantity) && quantity > 0)
  const subtotalUsd = items.reduce((sum, { product, quantity }) => sum + Math.round(Number(product.price) * 100) * quantity, 0) / 100
  const shipping = Number(option?.cost)
  const ready = validPrices && option && Number.isFinite(shipping) && shipping >= 0

  function review(event) {
    event.preventDefault()
    const fields = [...contact, ...(method === 'shipping' ? address : [])].map(([name]) => name)
    const parsed = deliverySchema.safeParse(Object.fromEntries([['method', method], ...fields.map(name => [name, values[name] ?? profile?.[name] ?? ''])]))
    if (!parsed.success) {
      const errors = Object.fromEntries(parsed.error.issues.filter(issue => issue.path[0]).map(issue => [issue.path[0], issue.message]))
      setFieldErrors(errors)
      setError('Revisá los campos señalados antes de continuar.')
      requestAnimationFrame(() => document.getElementById(`checkout-${Object.keys(errors)[0]}`)?.focus())
      return
    }
    setFieldErrors({}); setDraft(parsed.data); setError(''); setDelivery(parsed.data)
  }
  async function confirmOrder() {
    if (lock.current || !ready || uncertain) return
    lock.current = true; setBusy(true); onBusy(true); setError('')
    try {
      let current = order
      if (!current) {
        // No se envían precios, importes, estado ni datos del punto de retiro.
        try {
          const result = await jsonRequest('/api/v1/orders', {
            items: items.map(({ product, quantity }) => ({ product_id: product.id, quantity })), delivery,
          })
          current = result.order
          if (!current?.id) throw new Error('Respuesta de pedido inválida.')
          setOrder(current)
        } catch (failure) {
          // Ante una respuesta perdida no repetir automáticamente un POST no idempotente.
          if (failure instanceof TypeError || failure instanceof SyntaxError) {
            setUncertain(true)
            throw new Error('No pudimos confirmar si se creó el pedido. No repitas el pedido: consultá a la tienda antes de volver a intentar.', { cause: failure })
          }
          throw failure
        }
        // La RPC fija el tipo de cambio y los importes ARS. Se muestran antes de redirigir.
        return
      }
      window.location.assign(whatsappUrl(orderMessage(current, items, delivery)))
    } catch (failure) { setError(failure.message || 'No pudimos abrir WhatsApp. Volvé a intentar.') }
    finally { lock.current = false; setBusy(false); onBusy(false) }
  }

  if (!user) return <><p>Iniciá sesión para continuar con tu pedido. Tu carrito se conserva.</p><AuthForm /></>
  return <div className="checkout-flow" aria-busy={busy}>
    <p className="eyebrow">Carrito → <strong>{delivery ? 'Revisión' : 'Datos de entrega'}</strong> → WhatsApp</p>
    {error && <p className="auth-message" role="alert">{error}</p>}
    {!options ? <><p>Cargando opciones de entrega…</p>{error && <button className="text-button" onClick={() => setLoad(value => value + 1)}>Reintentar</button>}</> : !delivery ?
      <form className="product-form" onSubmit={review} noValidate>
        <fieldset className="checkout-methods"><legend>Método de entrega</legend>
          {['shipping', 'pickup'].map(value => {
            const available = options.find(o => o.method === value)
            return <label key={value}><input type="radio" name="method" value={value} checked={method === value} disabled={!available} onChange={() => setMethod(value)} />{value === 'shipping' ? 'Envío' : 'Retiro'}{Number(available?.cost) === 0 ? ' gratis' : available ? ` · ${money(available.cost)}` : ' no disponible'}{value === 'shipping' ? ' a domicilio' : ''}</label>
          })}
        </fieldset>
        {[...contact, ...(method === 'shipping' ? address : [])].map(([name, label, max]) => <label key={name} htmlFor={`checkout-${name}`}>{label}<input id={`checkout-${name}`} name={name} aria-label={label} type={name === 'phone' ? 'tel' : 'text'} autoComplete={{ first_name: 'given-name', last_name: 'family-name', phone: 'tel', street: 'address-line1', apartment: 'address-line2', postal_code: 'postal-code', city: 'address-level2', province: 'address-level1' }[name] || 'off'} inputMode={name === 'phone' ? 'tel' : name === 'postal_code' ? 'text' : undefined} maxLength={max} required={!['apartment', 'instructions'].includes(name)} aria-invalid={Boolean(fieldErrors[name])} aria-describedby={fieldErrors[name] ? `checkout-${name}-error` : undefined} value={values[name] ?? profile?.[name] ?? ''} onChange={event => { setValues(current => ({ ...current, [name]: event.target.value })); setFieldErrors(current => ({ ...current, [name]: undefined })) }} />{fieldErrors[name] && <span className="field-error" id={`checkout-${name}-error`}>{fieldErrors[name]}</span>}</label>)}
        {method === 'pickup' && option && <Pickup option={option} />}
        {!validPrices && <p role="alert">No pudimos obtener los precios actuales. Actualizá el catálogo antes de continuar.</p>}
        <button className="button dark" disabled={!ready}>Revisar pedido</button>
        <button type="button" className="text-button" onClick={onBack}>Volver al carrito</button>
      </form> : <>
        <h3>Revisión del pedido</h3>
        <ul className="checkout-items">{items.map(({ product, quantity }) => <li key={product.id}>{product.name} · {product.size} × {quantity}</li>)}</ul>
        <p>{delivery.first_name} {delivery.last_name} · {delivery.phone}</p>
        {delivery.method === 'pickup' ? <Pickup option={order?.order_delivery || option} /> : <p>{delivery.street} {delivery.street_number} {delivery.apartment}<br />{delivery.postal_code} · {delivery.city} · {delivery.province}<br />{delivery.instructions}</p>}
        <dl className="account-details"><dt>Productos (precio base USD)</dt><dd>{dollars(subtotalUsd)}</dd><dt>Envío (ARS)</dt><dd>{money(order?.shipping_cost ?? shipping)}</dd>
          {order && <><dt>Subtotal convertido (ARS)</dt><dd>{money(order.subtotal)}</dd><dt>Total a pagar (ARS)</dt><dd><strong>{money(order.total)}</strong></dd></>}</dl>
        {!order && <p className="auth-message">Cotizá el pedido para revisar el total en ARS. El pago y la entrega se coordinan por WhatsApp.</p>}
        {order && <p className="auth-message">{Number(order.fx_rate) > 0 ? `Cotización MEP aplicada: ${new Intl.NumberFormat('es-AR').format(Number(order.fx_rate))} ARS/USD. ` : ''}El total de este pedido queda fijo.</p>}
        {order && <p className="auth-message">Pedido pendiente: {order.id}. Todavía no está pagado. Coordiná la compra por WhatsApp.</p>}
        <button className="button dark" disabled={busy || !ready || uncertain} onClick={confirmOrder}>{busy ? 'Procesando…' : order ? 'Confirmar pedido por WhatsApp' : 'Cotizar pedido en ARS'}</button>
        {!order && <button className="text-button" disabled={busy || uncertain} onClick={() => { setValues(draft); setDelivery(null); setError('') }}>Editar entrega</button>}
      </>}
  </div>
}

function Pickup({ option }) {
  return <address className="checkout-pickup"><strong>{option.pickup_name}</strong><br />{option.pickup_address}<br />Horario: {option.pickup_hours}<br />Tel: {option.pickup_contact}</address>
}
