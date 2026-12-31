import { promises } from './fs'

export const readFile = promises.readFile
export const writeFile = promises.writeFile
export const stat = promises.stat
export const lstat = promises.lstat
export const readdir = promises.readdir
export const mkdir = promises.mkdir
export const unlink = promises.unlink
export const rm = promises.rm
export const rmdir = promises.rmdir
export const rename = promises.rename
export const copyFile = promises.copyFile
export const access = promises.access
export const realpath = promises.realpath

export default promises
