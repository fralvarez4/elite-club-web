// Opening WhatsApp never confirms a sale or changes stock.
export async function POST() {
  return Response.json({ error: 'El stock se ajusta manualmente desde administración.' }, { status: 410, headers: { 'Cache-Control': 'no-store' } })
}