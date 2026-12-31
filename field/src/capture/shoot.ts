import * as Crypto from 'expo-crypto'
import type { CameraPhotoOutput, Photo } from 'react-native-vision-camera'
import type { Compass, Quality } from './model'
import { measure } from './quality'

export interface Shot {
  clientPhotoUuid: string; takenAt: string; timeZone: string; utcOffsetMinutes: number
  /** The JPEG exactly as the camera made it. */
  bytes: Uint8Array; sha256: string; quality: Quality | null; compass: Compass | null
}
export async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new Uint8Array(bytes))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The photo comes from the camera itself, not from the screen. So the faint earlier photo cannot be in it. */
export async function shoot(output: CameraPhotoOutput, compass: Compass | null): Promise<Shot> {
  const now = new Date() // the clock of the phone. No screen can change it.
  const photo = await output.capturePhoto({ flashMode: 'off', enableShutterSound: true }, {})
  try {
    const bytes = new Uint8Array(await photo.getFileDataAsync()).slice() // our own copy: the camera's memory is released below
    return {
      clientPhotoUuid: Crypto.randomUUID(), takenAt: now.toISOString(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffsetMinutes: -now.getTimezoneOffset(),
      bytes, sha256: await sha256(bytes), compass, quality: await look(photo).catch(() => null),
    }
  } finally {
    photo.dispose()
  }
}
async function look(photo: Photo): Promise<Quality | null> {
  const image = await photo.toImageAsync()
  try {
    const scale = 640 / Math.max(image.width, image.height)
    const small = await image.resizeAsync(Math.round(image.width * scale), Math.round(image.height * scale))
    try { return measure(await small.toRawPixelDataAsync()) } finally { small.dispose() }
  } finally { image.dispose() }
}
