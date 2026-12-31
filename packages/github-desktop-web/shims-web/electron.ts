type Listener = (event: any, ...args: any[]) => void

const listeners = new Map<string, Set<Listener>>()
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>()
let seq = 1

function getBootData(): Record<string, any> {
  if (typeof window === 'undefined') return {}
  if ((window as any).__MTP_GHD_BOOT__) return (window as any).__MTP_GHD_BOOT__
  try {
    const params = new URLSearchParams(window.location.search)
    const bootRaw = params.get('boot')
    if (bootRaw) {
      const parsed = JSON.parse(bootRaw)
      ;(window as any).__MTP_GHD_BOOT__ = parsed
      return parsed
    }
  } catch {}
  return {}
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', (event: MessageEvent) => {
    const data = event.data
    if (!data || typeof data !== 'object') return

    if (data.__mtpGhdReply === true && typeof data.id === 'number') {
      const entry = pending.get(data.id)
      if (!entry) return
      pending.delete(data.id)
      if (data.ok) {
        entry.resolve(data.result)
      } else {
        entry.reject(new Error(String(data.error || 'Bridge RPC failed')))
      }
      return
    }

    if (data.__mtpGhdEvent === true && typeof data.channel === 'string') {
      const set = listeners.get(data.channel)
      if (!set) return
      const args = Array.isArray(data.args) ? data.args : []
      for (const fn of [...set]) {
        try {
          fn({ sender: null }, ...args)
        } catch (err) {
          console.error('[GHD Web IPC] listener error on', data.channel, err)
        }
      }
    }
  })
}

export const ipcRenderer = {
  send(channel: string, ...args: any[]) {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      window.parent.postMessage({ __mtpGhdIpc: true, kind: 'send', channel, args }, '*')
    }
  },

  sendSync(channel: string, ...args: any[]) {
    const boot = getBootData()
    if (channel === 'get-path') {
      const key = String(args[0] || 'userData')
      return boot.paths?.[key] ?? boot[key] ?? (key === 'temp' ? '/tmp' : '/tmp/marktextpro-ghd')
    }
    return undefined
  },

  invoke(channel: string, ...args: any[]): Promise<any> {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) {
      return Promise.resolve(undefined)
    }
    const id = seq++
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      window.parent.postMessage({ __mtpGhdIpc: true, kind: 'invoke', id, channel, args }, '*')
    })
  },

  on(channel: string, listener: Listener) {
    let set = listeners.get(channel)
    if (!set) {
      set = new Set()
      listeners.set(channel, set)
    }
    set.add(listener)
    return ipcRenderer
  },

  once(channel: string, listener: Listener) {
    const wrapped: Listener = (event, ...args) => {
      ipcRenderer.removeListener(channel, wrapped)
      listener(event, ...args)
    }
    return ipcRenderer.on(channel, wrapped)
  },

  removeListener(channel: string, listener: Listener) {
    listeners.get(channel)?.delete(listener)
    return ipcRenderer
  },

  removeAllListeners(channel?: string) {
    if (channel) listeners.delete(channel)
    else listeners.clear()
    return ipcRenderer
  }
}

export const clipboard = {
  writeText(text: string) {
    void ipcRenderer.invoke('__mtp::clipboard-write', text).catch(() => {
      void navigator.clipboard?.writeText?.(text)
    })
  },
  readText() {
    return ''
  },
  writeHTML(markup: string) {
    void clipboard.writeText(markup)
  }
}

export const shell = {
  openExternal(url: string) {
    return ipcRenderer.invoke('open-external', url)
  },
  openPath(path: string) {
    return ipcRenderer.invoke('open-external', path).then(() => '')
  },
  showItemInFolder(path: string) {
    return ipcRenderer.invoke('show-item-in-folder', path)
  },
  trashItem(path: string) {
    return ipcRenderer.invoke('move-to-trash', path)
  }
}

export const webFrame = {
  setZoomFactor: () => {},
  getZoomFactor: () => 1
}

export const webUtils = {
  getPathForFile: (f: File) => (f as any)?.path || f.name
}

export const nativeTheme = {
  shouldUseDarkColors: false,
  themeSource: 'system',
  on: () => nativeTheme,
  removeListener: () => nativeTheme
}

export const app = {
  getPath: (name: string) => ipcRenderer.sendSync('get-path', name),
  getVersion: () => '3.6.3',
  getName: () => 'GitHub Desktop'
}

export default {
  ipcRenderer,
  clipboard,
  shell,
  webFrame,
  webUtils,
  nativeTheme,
  app
}
