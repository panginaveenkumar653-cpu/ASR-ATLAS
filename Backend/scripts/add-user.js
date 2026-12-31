// Adds one account. The password is typed here, hidden, and only its hash is stored.
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { createUser, openDb, passwordProblem, ROLES } from '../src/db.js'

let hidden = false
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk)
    done()
  },
})
const prompt = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY })
const ask = async (question) => (await prompt.question(question)).trim()
async function askHidden(question) {
  process.stdout.write(question)
  hidden = true
  const answer = await prompt.question('')
  hidden = false
  process.stdout.write('\n')
  return answer
}

try {
  const username = await ask('Username: ')
  const name = await ask('Full name: ')
  const role = await ask(`Role (${ROLES.join(', ')}): `)
  if (!ROLES.includes(role)) throw new Error(`Role must be one of: ${ROLES.join(', ')}.`)
  const areaText = await ask('Areas: "all", or a list such as  Mandal; Mandal/GP : ')
  if (!areaText) throw new Error('Give at least one area, or "all".')
  const allAreas = areaText.toLowerCase() === 'all'
  const areas = allAreas ? [] : areaText.split(';').map((part) => {
    const [mandal, gp] = part.split('/').map((text) => text.trim())
    if (!mandal) throw new Error('An area has no mandal name.')
    return { mandal, gp: gp || null }
  })
  const password = await askHidden('Password (at least 10 characters, not shown): ')
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  if (password !== await askHidden('Same password again: ')) throw new Error('The passwords do not match.')
  await createUser(openDb(), { username, name, role, password, allAreas, areas })
  console.log(`Added ${username}. You can sign in now.`)
} catch (error) {
  console.error(/UNIQUE/.test(error.message) ? 'That username is already used.' : error.message)
  process.exitCode = 1
} finally {
  prompt.close()
}
