// The only file that uses the microphone.
import { AudioModule, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio'
import { Directory, File, Paths } from 'expo-file-system'

/** Clear speech, and small: about 250 kB for a minute. */
const OPTIONS = { extension: '.m4a', sampleRate: 16_000, numberOfChannels: 1, bitRate: 32_000, outputFormat: 'mpeg4', audioEncoder: 'aac' } as const

/** Android writes the sound to a private file while it records. One that was left over when the app was closed goes here. */
export function clearRecordings() {
  try { const folder = new Directory(Paths.cache, 'Audio'); if (folder.exists) folder.delete() } catch { /* tried again next time */ }
}
export interface Recording { /** Ends it. The file is deleted as soon as it is read. */ stop: () => Promise<Uint8Array> }
/** null: the microphone is not allowed. */
export async function startRecording(): Promise<Recording | null> {
  if (!(await requestRecordingPermissionsAsync()).granted) return null
  clearRecordings()
  await setAudioModeAsync({ allowsRecording: true })
  const recorder = new AudioModule.AudioRecorder(OPTIONS)
  try {
    await recorder.prepareToRecordAsync()
    recorder.record()
  } catch (error) { recorder.release(); throw error }
  return {
    stop: async () => {
      try {
        await recorder.stop()
        if (!recorder.uri) throw new Error('No recording')
        const bytes = await new File(recorder.uri).bytes()
        if (bytes.length === 0) throw new Error('Empty recording')
        return bytes
      } finally { recorder.release(); clearRecordings() }
    },
  }
}
