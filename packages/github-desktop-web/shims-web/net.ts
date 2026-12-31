export function isIPv4(input: string): boolean {
  const parts = input.split('.')
  if (parts.length !== 4) return false
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false
    const n = Number(p)
    return n >= 0 && n <= 255
  })
}

export function createServer() {
  return {
    unref: () => {},
    on: () => {},
    removeAllListeners: () => {},
    listen: () => {},
    close: () => {},
    address: () => null
  }
}

export type Server = any
export type Socket = any
export type AddressInfo = { port: number }
