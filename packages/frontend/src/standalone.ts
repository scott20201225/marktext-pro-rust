import { installElectronCompatBridge } from './bridge/electronCompat'

export const installStandaloneBridge = (): void => {
  installElectronCompatBridge()
}

// Install synchronously as soon as standalone.ts loads so `window.electron`,
// `window.fileUtils`, and `window.ripgrep` are ready before Pinia stores boot.
installElectronCompatBridge()

export const isStandaloneRenderer = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.marktextpro?.env?.standalone)
