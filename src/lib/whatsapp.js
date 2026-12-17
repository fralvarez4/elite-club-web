export const whatsappNumber = '5491127124356'
export const inquiryMessage = 'Hola, quiero consultar por los productos de Elite Club.'
export function whatsappUrl(message) {
  return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`
}
export function orderMessage(order, items, delivery) {
  return [
    'Hola, quiero coordinar la compra de mi pedido de Elite Club.',
    ...items.map(({ product, quantity }) => `${quantity} × ${product.name} · ${product.color || ''} · Talle ${product.size}`),
    `Total cotizado: ARS ${order.total}`,
    `Entrega: ${delivery.method === 'pickup' ? 'Retiro' : 'Envío a domicilio'}`,
    ...(delivery.method === 'shipping' ? [`Dirección: ${delivery.street} ${delivery.street_number} ${delivery.apartment || ''}, ${delivery.postal_code}, ${delivery.city}, ${delivery.province}`, ...(delivery.instructions ? [`Indicaciones: ${delivery.instructions}`] : [])] : []),
    `Contacto: ${delivery.first_name} ${delivery.last_name} · ${delivery.phone}`,
    'Quisiera acordar el pago y la entrega. El pedido todavía no está pagado.',
  ].join('\n')
}
