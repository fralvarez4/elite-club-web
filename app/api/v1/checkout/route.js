// Online payments are disabled, including direct calls from older clients.
export async function POST() {
  return Response.json({ error: 'El pago online está deshabilitado. Coordiná tu compra por WhatsApp.' }, { status: 410, headers: { 'Cache-Control': 'no-store' } })
}