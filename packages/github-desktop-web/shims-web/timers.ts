export function setImmediate(fn: (...args: any[]) => void, ...args: any[]) {
  return window.setTimeout(() => fn(...args), 0)
}
export function clearImmediate(id: number) {
  window.clearTimeout(id)
}
export default { setImmediate, clearImmediate }
