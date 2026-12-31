export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '')
export const TEST_BUILD = process.env.EXPO_PUBLIC_TEST_BUILD === '1'
