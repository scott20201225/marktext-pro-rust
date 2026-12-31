if (typeof globalThis.setImmediate !== 'function') {
  globalThis.setImmediate = function (fn, ...args) {
    return window.setTimeout(() => fn(...args), 0)
  }
}
if (typeof globalThis.clearImmediate !== 'function') {
  globalThis.clearImmediate = function (id) {
    window.clearTimeout(id)
  }
}
