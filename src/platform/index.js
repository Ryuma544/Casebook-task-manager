// Platform selection. UI code imports this module only; it never sees
// Capacitor or Electron APIs.

import { Capacitor } from '@capacitor/core'

export async function createPlatform() {
  const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}

  if (typeof window !== 'undefined' && window.taskBridge) {
    const { createDesktopPlatform } = await import('./desktop.js')
    return createDesktopPlatform(window.taskBridge)
  }

  let native = false
  try {
    native = Capacitor.isNativePlatform()
  } catch (error) {
    native = false
  }

  if (native) {
    const { createAndroidPlatform } = await import('./android.js')
    return createAndroidPlatform()
  }

  const { createWebPlatform } = await import('./web.js')
  return createWebPlatform(env)
}
