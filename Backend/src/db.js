import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import bcrypt from 'bcryptjs'

export const ROLES = ['officer', 'engineer', 'reviewer', 'field_staff']
const DEFAULT_FILE = path.join(import.meta.dirname, '..', 'data', 'atlas.db')

export function openDb(file = process.env.DB_FILE || DEFAULT_FILE) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('officer', 'engineer', 'reviewer', 'field_staff')),
      all_areas INTEGER NOT NULL CHECK (all_areas IN (0, 1)),
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_areas (
      user_id TEXT NOT NULL REFERENCES users (user_id),
      mandal TEXT NOT NULL,
      gp TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users (user_id),
      expires_at INTEGER NOT NULL
    );
  `)
  return db
}

// Returns what is wrong with a new password, or null.
export function passwordProblem(password) {
  if (password.length < 10) return 'Use at least 10 characters.'
  if (bcrypt.truncates(password)) return 'Use a shorter password (72 bytes at most).'
  return null
}

export async function createUser(db, { username, name, role, password, allAreas = false, areas = [] }) {
  if (!username || !name) throw new Error('Username and name are needed.')
  if (!ROLES.includes(role)) throw new Error(`Role must be one of: ${ROLES.join(', ')}.`)
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  const hash = await bcrypt.hash(password, 12)
  const userId = randomUUID()
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?)').run(userId, username, name, role, allAreas ? 1 : 0, hash)
    const addArea = db.prepare('INSERT INTO user_areas VALUES (?, ?, ?)')
    for (const { mandal, gp } of areas) addArea.run(userId, mandal, gp ?? null)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return userId
}

// Read on every request, so a changed role or area works at once.
export function readUser(db, userId) {
  const row = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId)
  const areas = db.prepare('SELECT mandal, gp FROM user_areas WHERE user_id = ? ORDER BY mandal, gp').all(userId)
  return { userId, name: row.name, role: row.role, allAreas: row.all_areas === 1, areas: areas.map((area) => ({ ...area })) }
}
