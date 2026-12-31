import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import svgLoader from 'vite-svg-loader'

const srcDir = resolve(__dirname, 'src')

export default defineConfig({
  plugins: [
    vue(),
    svgLoader({
      defaultImport: 'component'
    })
  ],
  resolve: {
    alias: {
      '@': srcDir,
      '@shared': resolve(__dirname, 'shared'),
      common: resolve(__dirname, 'common'),
      muya: resolve(__dirname, '../muyajs'),
      path: 'pathe',
      'electron-log/renderer': resolve(srcDir, 'shims/electron-log.ts'),
      'electron-log': resolve(srcDir, 'shims/electron-log.ts'),
      'native-keymap': resolve(srcDir, 'shims/native-keymap.ts'),
      '@hfelix/electron-localshortcut': resolve(srcDir, 'shims/noop.ts')
    }
  },
  define: {
    global: 'globalThis'
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts']
  }
})
