export function promisify<T extends (...args: any[]) => any>(fn: T) {
  return (...args: any[]) =>
    new Promise((resolve, reject) => {
      fn(...args, (err: any, res: any) => {
        if (err) reject(err)
        else resolve(res)
      })
    })
}

export function stripVTControlCharacters(str: string): string {
  // Strip ANSI escape sequences
  return str.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
}

export function inherits(ctor: any, superCtor: any) {
  if (!ctor || !superCtor) return
  ctor.super_ = superCtor
  Object.setPrototypeOf(ctor.prototype, superCtor.prototype)
}

export function debuglog() {
  return () => {}
}

export default {
  promisify,
  stripVTControlCharacters,
  inherits,
  debuglog
}
