const boot = (typeof window !== 'undefined' ? (window as any).__MTP_GHD_BOOT__ : null) || {}

const proc: any = {
  platform: boot.platform || 'darwin',
  arch: boot.arch || 'arm64',
  env: {
    NODE_ENV: 'production',
    HOME: boot.home || '/Users/user',
    PATH: '/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin',
    GIT_TERMINAL_PROMPT: '0',
    ...(boot.env || {})
  },
  versions: {
    node: '20.0.0',
    electron: '0.0.0',
    chrome: '120.0.0'
  },
  resourcesPath: boot.userData || '/tmp',
  execPath: '/usr/bin/MarkTextPro',
  pid: 1,
  argv: ['MarkTextPro'],
  cwd: () => boot.cwd || '/',
  nextTick: (fn: (...args: any[]) => void, ...args: any[]) => {
    Promise.resolve().then(() => fn(...args))
  },
  on: () => proc,
  once: () => proc,
  off: () => proc,
  removeListener: () => proc,
  emit: () => false,
  hrtime: (prev?: [number, number]) => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const sec = Math.floor(now / 1000)
    const ns = Math.floor((now % 1000) * 1e6)
    if (!prev) return [sec, ns]
    let ds = sec - prev[0]
    let dns = ns - prev[1]
    if (dns < 0) {
      ds -= 1
      dns += 1e9
    }
    return [ds, dns]
  }
}

export = proc
