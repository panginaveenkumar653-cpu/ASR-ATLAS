// An invented hill for the browser tests: a ridge near 0,0, which is in the sea. Heights are written into PNG pixels ("terrarium").
import type { Page } from '@playwright/test'
import { crc32, deflateSync } from 'node:zlib'

const SIZE = 256
function png(pixels: Buffer): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, check])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(SIZE, 0); head.writeUInt32BE(SIZE, 4); head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}
function hill(z: number, x: number, y: number): Buffer {
  const pixels = Buffer.alloc(SIZE * (SIZE * 3 + 1))
  const worldSize = SIZE * 2 ** z
  for (let row = 0; row < SIZE; row += 1) for (let column = 0; column < SIZE; column += 1) {
    const longitude = ((x * SIZE + column) / worldSize) * 360 - 180
    const latitude = 180 - ((y * SIZE + row) / worldSize) * 360 // near the equator
    const height = 600 + 500 * Math.sin(longitude * 220) * Math.cos(latitude * 160)
    const value = height + 32768
    pixels.set([Math.floor(value / 256), Math.floor(value) % 256, Math.floor((value % 1) * 256)], row * (SIZE * 3 + 1) + 1 + column * 3)
  }
  return png(pixels)
}

export async function serveTerrain(page: Page, state: { mode: 'works' | 'noFile' | 'noTiles' | 'someTiles' } = { mode: 'works' }) {
  await page.route('https://terrain.invalid/**', (route) => {
    const headers = { 'access-control-allow-origin': '*' }
    const [, z, x, y] = /\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(route.request().url()) ?? []
    if (y === undefined) return state.mode === 'noFile' ? route.fulfill({ status: 500, headers }) : route.fulfill({ headers, json: { tilejson: '3.0.0', tiles: ['https://terrain.invalid/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: SIZE, minzoom: 0, maxzoom: 12, attribution: 'SAMPLE height credit' } })
    if (state.mode === 'noTiles' || (state.mode === 'someTiles' && Number(x) % 2)) return route.fulfill({ status: 404, headers })
    return route.fulfill({ headers, contentType: 'image/png', body: hill(Number(z), Number(x), Number(y)) })
  })
}
