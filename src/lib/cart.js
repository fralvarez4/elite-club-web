export function stockLimit(product) {
  return Number.isInteger(product?.stock) && product.stock >= 0 ? Math.min(99, product.stock) : 0
}
export function addItem(cart, product) {
  const max = stockLimit(product)
  if (!max) return cart
  const found = cart.find(item => item.id === product.id)
  return found ? cart.map(item => item.id === product.id ? { ...item, quantity: Math.min(max, item.quantity + 1) } : item) : [...cart, { id: product.id, quantity: 1 }]
}
export function setQuantity(cart, id, quantity, product) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > stockLimit(product)) return cart
  return cart.map(item => item.id === id ? { ...item, quantity } : item)
}
export function removeItem(cart, id) { return cart.filter(item => item.id !== id) }