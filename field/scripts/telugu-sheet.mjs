// Writes docs/telugu-review.csv: English beside Telugu, for the person who checks it. Opens in Excel.
import { mkdirSync, writeFileSync } from 'node:fs'
import { en } from '../src/strings/en.ts'
import { reviewed, te } from '../src/strings/te.ts'

const NAMES = ['«1»', '«2»', '«3»']
const show = (value, isOne) => String(typeof value === 'function' ? value(...(isOne ? [1, 1, 1] : NAMES)) : value)
const rows = [['Place', 'English', 'Telugu', 'Checked?', 'Better Telugu']]
function walk(english, telugu, at) {
  for (const [name, value] of Object.entries(english)) {
    const place = at ? `${at}.${name}` : name
    if (typeof value === 'object') { walk(value, telugu[name], place); continue }
    const add = (isOne) => rows.push([place, show(value, isOne), show(telugu[name], isOne), reviewed.includes(place) ? 'checked' : 'needs review', ''])
    add(false)
    if (typeof value === 'function' && show(value, true).replace(/1/g, '') !== show(value, false).replace(/«\d»/g, '')) add(true) // another wording for one
  }
}
walk(en, te, '')
const folder = new URL('../docs/', import.meta.url)
mkdirSync(folder, { recursive: true })
writeFileSync(new URL('telugu-review.csv', folder), '\uFEFF' + rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n') + '\r\n')
console.log(`docs/telugu-review.csv: ${rows.length - 1} rows, ${rows.filter((row) => row[3] === 'needs review').length} need review`)
