import backupProducts from '../data/products.json' with { type: 'json' }
import { getSupabaseClient } from './supabase.js'

// Se ejecuta desde las páginas del servidor; los avisos aparecen en la terminal de Next.js.
export async function getProducts({ clientFactory = getSupabaseClient, logger = console } = {}) {
  try {
    const client = clientFactory()
    if (!client) {
      logger.warn('[Elite Club/products] Supabase sin configurar. Usando respaldo temporal products.json.')
      return backupProducts
    }
    let { data, error } = await client.from('products')
      .select('id,name,size,brand,type,image,price,stock,created_at')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
      .abortSignal(AbortSignal.timeout(8000))
    if (error?.code === '42703' && error.message?.includes('created_at')) {
      const previous = await client.from('products').select('id,name,size,brand,type,image,price,stock')
        .eq('is_active', true).order('sort_order', { ascending: true }).order('id', { ascending: true })
        .abortSignal(AbortSignal.timeout(8000))
      data = previous.data; error = previous.error
    }
    // Before migration 013, all products are still active. The admin DELETE
    // endpoint separately refuses the legacy destructive RPC in that schema.
    if (error?.code === '42703' && error.message?.includes('is_active')) {
      logger.warn('[Elite Club/products] Aplicá la migración 013 para habilitar productos inactivos.')
      const legacy = await client.from('products').select('id,name,size,brand,type,image,price,stock,created_at')
        .order('sort_order', { ascending: true }).order('id', { ascending: true })
        .abortSignal(AbortSignal.timeout(8000))
      data = legacy.data; error = legacy.error
    }
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('Supabase devolvió una respuesta de productos inválida.')
    if (!data.length) logger.warn('[Elite Club/products] Supabase devolvió 0 productos. Revisá el seed y la política SELECT. No se sustituye por el JSON.')
    return data
  } catch (error) {
    logger.error('[Elite Club/products] ERROR al leer Supabase. Catálogo no disponible; no se sustituye por productos potencialmente inactivos.', {
      category: error?.code === '42501' ? 'permission_denied' : 'catalog_read_failed',
    })
    return []
  }
}
