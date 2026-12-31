const boot = (typeof window !== 'undefined' ? (window as any).__MTP_GHD_BOOT__ : null) || {}

export const EOL = boot.platform === 'win32' ? '\r\n' : '\n'
export function platform() {
  return boot.platform || 'darwin'
}
export function arch() {
  return boot.arch || 'arm64'
}
export function homedir() {
  return boot.paths?.home || '/Users/user'
}
export function tmpdir() {
  return boot.paths?.temp || '/tmp'
}
export function release() {
  return '24.0.0'
}
export function cpus() {
  return [{ model: 'CPU', speed: 2400 }]
}

export default {
  EOL,
  platform,
  arch,
  homedir,
  tmpdir,
  release,
  cpus
}
