// Starts Vitest from the folder's true path. On Windows, VS Code may open the
// project as "c:\" instead of "C:\", and Vitest then loads twice and fails.
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

process.chdir(realpathSync.native('.'))
process.argv.push('run')
await import(pathToFileURL(realpathSync.native('node_modules/vitest/vitest.mjs')).href)
