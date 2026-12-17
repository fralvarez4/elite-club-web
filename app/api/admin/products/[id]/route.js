import { getSupabaseServerClient } from '../../../../../src/lib/supabaseServer'
import { requireAdmin, adminFailure, productInput, AdminError } from '../../../../../src/lib/admin'
import { protectedRpc } from '../../../../../src/lib/rateLimit'

export async function PATCH(request, { params }) {
  try {
    const client = await getSupabaseServerClient()
    await requireAdmin(client)
    const product = await productInput(request)
    const { id } = await params
    const data = await protectedRpc(client, 'elite_admin_update_product', { p_id: id, p_product: product })
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return adminFailure(error) }
}
export async function DELETE(request, { params }) {
  try {
    const client = await getSupabaseServerClient()
    await requireAdmin(client)
    if (request.headers.get('origin') !== new URL(request.url).origin) throw new AdminError(403, 'Origen no permitido.')
    const { id } = await params
    // Refuse the old destructive RPC until the inactive-product migration exists.
    const probe = await client.from('products').select('is_active').eq('id', id).maybeSingle()
    if (probe.error) throw new AdminError(503, 'Aplicá la migración 013 antes de desactivar productos.')
    if (!probe.data) throw new AdminError(404, 'Producto no encontrado.')
    const data = await protectedRpc(client, 'elite_admin_deactivate_product', { p_id: id })
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return adminFailure(error) }
}

export async function POST(request, { params }) {
  try {
    const client = await getSupabaseServerClient()
    await requireAdmin(client)
    if (request.headers.get('origin') !== new URL(request.url).origin) throw new AdminError(403, 'Origen no permitido.')
    const { id } = await params
    const data = await protectedRpc(client, 'elite_admin_activate_product', { p_id: id })
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return adminFailure(error) }
}