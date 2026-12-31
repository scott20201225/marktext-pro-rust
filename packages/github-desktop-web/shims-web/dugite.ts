import {
  GitError,
  GitErrorRegexes
} from 'dugite/build/lib/errors'
import { parseError } from 'dugite/build/lib/parse-error'
import { parseBadConfigValueErrorInfo } from 'dugite/build/lib/parse-bad-config-value-error-info'
import { ipcRenderer } from './electron'

export { GitError, GitErrorRegexes, parseError, parseBadConfigValueErrorInfo }

export class ExecError extends Error {
  public code?: string
  public constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

export interface IGitResult {
  readonly stdout: string | Buffer
  readonly stderr: string | Buffer
  readonly exitCode: number
}

export interface IGitExecutionOptions {
  readonly customEnv?: Record<string, string | undefined>
  readonly env?: Record<string, string | undefined>
  readonly stdin?: string | Buffer
  readonly stdinEncoding?: BufferEncoding
  readonly encoding?: BufferEncoding | 'buffer'
  readonly processCallback?: (process: any) => void
  readonly maxBuffer?: number
}

export interface IGitSpawnOptions {
  readonly env?: Record<string, string | undefined>
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function base64ToUint8Array(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

function encodeStdin(stdin: string | Buffer | undefined): string | undefined {
  if (stdin === undefined || stdin === null) return undefined
  if (typeof stdin === 'string') {
    return bytesToBase64(new TextEncoder().encode(stdin))
  }
  return bytesToBase64(new Uint8Array(stdin))
}

function decodeOutput(b64: string, encoding: BufferEncoding | 'buffer' | undefined): any {
  const bytes = base64ToUint8Array(b64)
  if (encoding === 'buffer') {
    return Buffer.from(bytes)
  }
  return new TextDecoder('utf-8').decode(bytes)
}

export async function exec(
  args: string[],
  path: string,
  options?: IGitExecutionOptions
): Promise<IGitResult> {
  const env: Record<string, string> = {}
  const srcEnv = options?.env || options?.customEnv
  if (srcEnv) {
    for (const [k, v] of Object.entries(srcEnv)) {
      if (typeof v === 'string') env[k] = v
    }
  }

  const res = (await ipcRenderer.invoke('__mtp::git-exec', {
    args,
    cwd: path || '',
    env,
    stdinBase64: encodeStdin(options?.stdin)
  })) as { exitCode: number; stdoutBase64: string; stderrBase64: string }

  return {
    exitCode: res?.exitCode ?? 1,
    stdout: decodeOutput(res?.stdoutBase64 || '', options?.encoding),
    stderr: decodeOutput(res?.stderrBase64 || '', options?.encoding)
  }
}

export function spawn(
  args: string[],
  path: string,
  options?: IGitSpawnOptions
): any {
  const listeners = new Map<string, Set<(...a: any[]) => void>>()
  const emit = (ev: string, ...evArgs: any[]) => {
    for (const fn of [...(listeners.get(ev) ?? [])]) {
      try {
        fn(...evArgs)
      } catch {}
    }
  }

  const makeStream = () => {
    const sListeners = new Map<string, Set<(...a: any[]) => void>>()
    return {
      on(ev: string, fn: (...a: any[]) => void) {
        const set = sListeners.get(ev) ?? new Set()
        set.add(fn)
        sListeners.set(ev, set)
        return this
      },
      removeListener(ev: string, fn: (...a: any[]) => void) {
        sListeners.get(ev)?.delete(fn)
        return this
      },
      setEncoding: () => {},
      _push(chunk: Buffer) {
        for (const fn of [...(sListeners.get('data') ?? [])]) fn(chunk)
      },
      _end() {
        for (const fn of [...(sListeners.get('end') ?? [])]) fn()
      }
    }
  }

  const stdout = makeStream()
  const stderr = makeStream()
  const stdinChunks: Uint8Array[] = []
  let started = false

  const child: any = {
    pid: Math.floor(Math.random() * 10000) + 1000,
    stdout,
    stderr,
    stdin: {
      write(chunk: string | Uint8Array) {
        stdinChunks.push(
          typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk)
        )
        return true
      },
      end(chunk?: string | Uint8Array) {
        if (chunk) this.write(chunk)
        void run()
      }
    },
    on(ev: string, fn: (...a: any[]) => void) {
      const set = listeners.get(ev) ?? new Set()
      set.add(fn)
      listeners.set(ev, set)
      return child
    },
    once(ev: string, fn: (...a: any[]) => void) {
      const w = (...a: any[]) => {
        child.removeListener(ev, w)
        fn(...a)
      }
      return child.on(ev, w)
    },
    removeListener(ev: string, fn: (...a: any[]) => void) {
      listeners.get(ev)?.delete(fn)
      return child
    },
    kill: () => {}
  }

  const run = async () => {
    if (started) return
    started = true
    try {
      let stdinBuf: Buffer | undefined
      if (stdinChunks.length > 0) {
        const total = stdinChunks.reduce((acc, c) => acc + c.length, 0)
        const merged = new Uint8Array(total)
        let off = 0
        for (const c of stdinChunks) {
          merged.set(c, off)
          off += c.length
        }
        stdinBuf = Buffer.from(merged)
      }
      const res = await exec(args, path, {
        env: options?.env,
        encoding: 'buffer',
        stdin: stdinBuf
      })
      if ((res.stdout as Buffer).length > 0) stdout._push(res.stdout as Buffer)
      stdout._end()
      if ((res.stderr as Buffer).length > 0) stderr._push(res.stderr as Buffer)
      stderr._end()
      emit('exit', res.exitCode, null)
      emit('close', res.exitCode, null)
    } catch (err) {
      emit('error', err)
      emit('close', 1, null)
    }
  }

  queueMicrotask(() => {
    void run()
  })

  return child
}

export const resolveEmbeddedGitDir = () => '/usr'
export const resolveGitExecPath = () => '/usr/bin'
export const resolveGitBinary = () => 'git'
export const setupEnvironment = (env: Record<string, string | undefined>) => ({ env, gitLocation: '/usr/bin/git' })
