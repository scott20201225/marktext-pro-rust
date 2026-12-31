import { ipcRenderer } from './electron'

export async function setPassword(service: string, account: string, password: string): Promise<void> {
  await ipcRenderer.invoke('__mtp::token-store', { op: 'set', service, account, password })
}

export async function getPassword(service: string, account: string): Promise<string | null> {
  const res = await ipcRenderer.invoke('__mtp::token-store', { op: 'get', service, account })
  return typeof res === 'string' && res.length > 0 ? res : null
}

export async function deletePassword(service: string, account: string): Promise<boolean> {
  return Boolean(await ipcRenderer.invoke('__mtp::token-store', { op: 'delete', service, account }))
}

export default {
  setPassword,
  getPassword,
  deletePassword
}
