import { describeError } from './api.js'
import { toBase64 } from './base64.js'

const now = () => new Date().toISOString()

// Wait longer after each failure: 30 s, 1 min, 2 min ... up to 15 min.
export const retryDelay = (failures) => Math.min(30000 * 2 ** Math.max(0, failures - 1), 15 * 60000)

export function createSync({ store, api }) {
  let running = null

  async function sendOne(report) {
    const wanted = report.payload.photoSha256
    let receipt = await api.putReport(report.id, report.payload)
    if (receipt.photoSha256 !== wanted && wanted) {
      receipt = await api.putPhoto(report.id, await store.getPhoto(report.id), wanted)
    }
    // The server must name the exact photo it holds. Otherwise the phone keeps its copy.
    if (receipt.photoSha256 !== wanted) throw Object.assign(new Error('mismatch'), { kind: 'bad-response' })
    await store.markSent(report.id, now())
  }

  async function run(includeBlocked) {
    let sent = 0
    for (const report of await store.listWaiting({ includeBlocked })) {
      try {
        await sendOne(report)
        sent += 1
      } catch (error) {
        const blocked = error.kind === 'rejected' || error.kind === 'refused'
        await store.markFailed(report.id, describeError(error), blocked)
        // One bad report must not hold back the others. A dead connection stops the round.
        if (!blocked) return { sent, problem: error.kind ?? 'unknown' }
      }
    }
    return { sent, problem: null }
  }

  return {
    // Two taps, or a tap during an automatic sync, share one run.
    syncReports({ manual = false } = {}) {
      running ??= run(manual).finally(() => { running = null })
      return running
    },

    async downloadWorks() {
      const data = await api.getWorks()
      await store.saveWorks(data, now())
      const wanted = new Map()
      for (const { viewpoints } of data.works) {
        for (const { lastPhoto } of viewpoints) if (lastPhoto?.photoId) wanted.set(lastPhoto.photoId, lastPhoto.url)
      }
      const held = await store.listOverlayIds()
      for (const id of held) if (!wanted.has(id)) await store.removeOverlay(id)
      let missing = 0
      for (const [id, url] of wanted) {
        if (held.includes(id)) continue
        try {
          await store.saveOverlay(id, toBase64(await api.getSignedFile(url)))
        } catch {
          missing += 1 // the works are still usable without this faint photo
        }
      }
      return { missing }
    },
  }
}
