import { ipcRenderer } from './electron'

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function base64ToBuffer(b64: string): Buffer {
  if (!b64) return Buffer.alloc(0)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return Buffer.from(out)
}

function makeStat(raw: { exists?: boolean; isFile?: boolean; isDir?: boolean; size?: number }) {
  return {
    isFile: () => Boolean(raw?.isFile),
    isDirectory: () => Boolean(raw?.isDir),
    isSymbolicLink: () => false,
    size: raw?.size ?? 0,
    mtimeMs: Date.now(),
    mtime: new Date()
  }
}

export const promises = {
  async readFile(path: string, encoding?: BufferEncoding | { encoding?: BufferEncoding | null } | null) {
    const enc = typeof encoding === 'string' ? encoding : encoding?.encoding
    if (enc) {
      return (await ipcRenderer.invoke('__mtp::fs', { op: 'readText', path })) as string
    }
    const b64 = (await ipcRenderer.invoke('__mtp::fs', { op: 'readBase64', path })) as string
    return base64ToBuffer(b64)
  },

  async writeFile(path: string, data: string | Buffer | Uint8Array, encoding?: BufferEncoding) {
    if (typeof data === 'string') {
      await ipcRenderer.invoke('__mtp::fs', { op: 'writeText', path, content: data })
    } else {
      await ipcRenderer.invoke('__mtp::fs', {
        op: 'writeBase64',
        path,
        base64: bytesToBase64(new Uint8Array(data))
      })
    }
  },

  async stat(path: string) {
    const st = await ipcRenderer.invoke('__mtp::fs', { op: 'stat', path })
    if (!st?.exists) {
      const err: any = new Error(`ENOENT: no such file or directory, stat '${path}'`)
      err.code = 'ENOENT'
      throw err
    }
    return makeStat(st)
  },

  async lstat(path: string) {
    return promises.stat(path)
  },

  async readdir(path: string) {
    return (await ipcRenderer.invoke('__mtp::fs', { op: 'readDir', path })) as string[]
  },

  async mkdir(path: string) {
    await ipcRenderer.invoke('__mtp::fs', { op: 'createDir', path })
  },

  async unlink(path: string) {
    await ipcRenderer.invoke('__mtp::fs', { op: 'delete', path })
  },

  async rm(path: string) {
    await ipcRenderer.invoke('__mtp::fs', { op: 'delete', path })
  },

  async rmdir(path: string) {
    await ipcRenderer.invoke('__mtp::fs', { op: 'delete', path })
  },

  async rename(src: string, dest: string) {
    await ipcRenderer.invoke('__mtp::fs', { op: 'rename', src, dest })
  },

  async copyFile(src: string, dest: string) {
    await ipcRenderer.invoke('__mtp::fs', { op: 'copyFile', src, dest })
  },

  async access(path: string) {
    const st = await ipcRenderer.invoke('__mtp::fs', { op: 'stat', path })
    if (!st?.exists) {
      const err: any = new Error(`ENOENT: '${path}'`)
      err.code = 'ENOENT'
      throw err
    }
  },

  async realpath(path: string) {
    return path
  }
}

function wrapCb<T extends (...a: any[]) => Promise<any>>(fn: T) {
  return (...args: any[]) => {
    const maybeCb = args[args.length - 1]
    if (typeof maybeCb === 'function') {
      const callArgs = args.slice(0, -1)
      fn(...callArgs).then(
        (res) => maybeCb(null, res),
        (err) => maybeCb(err)
      )
      return
    }
    return fn(...args)
  }
}

export const readFile = wrapCb(promises.readFile)
export const writeFile = wrapCb(promises.writeFile)
export const stat = wrapCb(promises.stat)
export const lstat = wrapCb(promises.lstat)
export const readdir = wrapCb(promises.readdir)
export const mkdir = wrapCb(promises.mkdir)
export const unlink = wrapCb(promises.unlink)
export const rm = wrapCb(promises.rm)
export const rename = wrapCb(promises.rename)
export const copyFile = wrapCb(promises.copyFile)
export const access = wrapCb(promises.access)
export const realpath = wrapCb(promises.realpath)

export const mkdirp = promises.mkdir
export const ensureDir = promises.mkdir
export const remove = promises.rm
export const move = promises.rename
export const copy = promises.copyFile
export async function pathExists(path: string): Promise<boolean> {
  const st = await ipcRenderer.invoke('__mtp::fs', { op: 'stat', path })
  return Boolean(st?.exists)
}

export function existsSync(): boolean {
  return false
}
export function readFileSync(): any {
  return ''
}
export function writeFileSync(): void {}
export function mkdirSync(): void {}
export function statSync() {
  return makeStat({ exists: false })
}
export function lstatSync() {
  return makeStat({ exists: false })
}

export function createReadStream(path: string, opts?: { start?: number; end?: number }) {
  const listeners = new Map<string, Set<(...a: any[]) => void>>()
  const emit = (ev: string, ...a: any[]) => {
    for (const fn of [...(listeners.get(ev) ?? [])]) fn(...a)
  }
  const stream: any = {
    on(ev: string, fn: (...a: any[]) => void) {
      const set = listeners.get(ev) ?? new Set()
      set.add(fn)
      listeners.set(ev, set)
      return stream
    },
    destroy: () => {}
  }

  void ipcRenderer
    .invoke('__mtp::fs', { op: 'readBase64', path })
    .then((b64: string) => {
      let buf = base64ToBuffer(b64)
      if (opts && (opts.start !== undefined || opts.end !== undefined)) {
        const start = opts.start ?? 0
        const end = opts.end !== undefined ? opts.end + 1 : buf.length
        buf = buf.subarray(start, end)
      }
      if (buf.length > 0) emit('data', buf)
      emit('end')
    })
    .catch((err) => emit('error', err))

  return stream
}

export default {
  promises,
  readFile,
  writeFile,
  stat,
  lstat,
  readdir,
  mkdir,
  mkdirp,
  ensureDir,
  unlink,
  rm,
  remove,
  rename,
  move,
  copy,
  copyFile,
  access,
  realpath,
  pathExists,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  statSync,
  lstatSync,
  createReadStream
}
