import pathBrowserify from 'path-browserify'

export const resolve = pathBrowserify.resolve.bind(pathBrowserify)
export const normalize = pathBrowserify.normalize.bind(pathBrowserify)
export const isAbsolute = pathBrowserify.isAbsolute.bind(pathBrowserify)
export const join = pathBrowserify.join.bind(pathBrowserify)
export const relative = pathBrowserify.relative.bind(pathBrowserify)
export const dirname = pathBrowserify.dirname.bind(pathBrowserify)
export const basename = pathBrowserify.basename.bind(pathBrowserify)
export const extname = pathBrowserify.extname.bind(pathBrowserify)
export const format = pathBrowserify.format.bind(pathBrowserify)
export const parse = pathBrowserify.parse.bind(pathBrowserify)
export const sep = '/'
export const delimiter = ':'
export const posix = pathBrowserify
export const win32 = pathBrowserify

export default {
  resolve,
  normalize,
  isAbsolute,
  join,
  relative,
  dirname,
  basename,
  extname,
  format,
  parse,
  sep,
  delimiter,
  posix,
  win32
}
