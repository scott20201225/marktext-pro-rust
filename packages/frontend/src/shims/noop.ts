import { keyboardEventToAccelerator, normalizeAccelerator } from '@/services/keybindingService'

export default {}
export const register = (): void => {}
export const unregister = (): void => {}
export const unregisterAll = (): void => {}
export const setKeyboardLayout = (): void => {}

export const isCompositionEvent = (event: KeyboardEvent): boolean => {
  return Boolean(event.isComposing || event.keyCode === 229)
}

export const isValidElectronAccelerator = (accel: string): boolean => {
  const norm = normalizeAccelerator(accel)
  return norm.length > 0
}

export const getAcceleratorFromKeyboardEvent = (
  event: KeyboardEvent
): { accelerator: string; isValid: boolean } => {
  const accelerator = keyboardEventToAccelerator(event)
  return {
    accelerator,
    isValid: accelerator.length > 0
  }
}
