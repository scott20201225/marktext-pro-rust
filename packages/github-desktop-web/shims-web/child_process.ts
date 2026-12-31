import { spawn as dugiteSpawn } from './dugite'

export type ChildProcess = any
export type SpawnOptions = Record<string, any>

export function spawn(command: string, args: string[] = [], opts?: SpawnOptions): any {
  if (command === 'git' || command.endsWith('/git') || command.endsWith('git.exe')) {
    return dugiteSpawn(args, opts?.cwd || '', opts)
  }
  const noopProc: any = {
    pid: 0,
    stdout: { on: () => {}, setEncoding: () => {} },
    stderr: { on: () => {}, setEncoding: () => {} },
    stdin: { write: () => false, end: () => {} },
    on(ev: string, fn: (...a: any[]) => void) {
      if (ev === 'close' || ev === 'exit') queueMicrotask(() => fn(1, null))
      return noopProc
    },
    once(ev: string, fn: (...a: any[]) => void) {
      return noopProc.on(ev, fn)
    },
    removeListener: () => noopProc,
    kill: () => {}
  }
  return noopProc
}

export function execFile(
  _file: string,
  _args: any,
  _opts?: any,
  cb?: (err: Error | null, stdout: string, stderr: string) => void
) {
  const fn = typeof _args === 'function' ? _args : typeof _opts === 'function' ? _opts : cb
  if (typeof fn === 'function') {
    queueMicrotask(() => fn(new Error('execFile unavailable in web sandbox'), '', ''))
  }
}

export default {
  spawn,
  execFile
}
