export const URL = globalThis.URL
export const URLSearchParams = globalThis.URLSearchParams

export function parse(urlStr: string) {
  try {
    const u = new globalThis.URL(urlStr)
    return {
      protocol: u.protocol,
      host: u.host,
      hostname: u.hostname,
      port: u.port,
      pathname: u.pathname,
      search: u.search,
      query: u.search.replace(/^\?/, ''),
      hash: u.hash,
      href: u.href
    }
  } catch {
    return { protocol: null, host: null, hostname: null, pathname: urlStr }
  }
}

export function format(obj: any): string {
  return obj?.href || String(obj || '')
}

export function pathToFileURL(p: string) {
  const norm = p.startsWith('/') ? p : `/${p}`
  return new globalThis.URL(`file://${encodeURI(norm)}`)
}

export function fileURLToPath(urlOrStr: string | URL): string {
  const s = typeof urlOrStr === 'string' ? urlOrStr : urlOrStr.toString()
  return decodeURIComponent(s.replace(/^file:\/\//, ''))
}

export default {
  URL,
  URLSearchParams,
  parse,
  format,
  pathToFileURL,
  fileURLToPath
}
