export const ARRIVAL_VALIDITY_MS = 21 * 24 * 60 * 60 * 1000
export function arrivalExpiresAt(product) {
  const created = Date.parse(product.created_at)
  return Number.isFinite(created) ? created + ARRIVAL_VALIDITY_MS : null
}
export function newestProducts(groups, count = Infinity, now = Date.now()) {
  return groups.filter(product => {
    const created = Date.parse(product.created_at)
    return Number.isFinite(created) && created <= now && now <= created + ARRIVAL_VALIDITY_MS
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id)).slice(0, count)
}