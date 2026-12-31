// Both values are public and are fixed when the app is built.
export const isTestBuild = process.env.EXPO_PUBLIC_TEST_BUILD === '1'
const address = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/$/, '')
/** null: the build has no safe address, and the app says so. */
export const apiUrl = (isTestBuild ? /^https?:\/\/\S+$/ : /^https:\/\/\S+$/).test(address) ? address : null
/** Photo links must be safe too. */
export const isSafeLink = (url: string) => (isTestBuild ? /^https?:\/\// : /^https:\/\//).test(url)
