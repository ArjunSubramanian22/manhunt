import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const FILES = ['.env', '.env.local', '.env.development', '.env.development.local']

export function parseEnv(text) {
  const out = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const name = trimmed.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    out[name] = value
  }
  return out
}

/** Load Expo env files. A non-empty shell variable wins over the files. */
export function loadProjectEnv(root) {
  const found = []
  const fromFiles = {}
  for (const file of FILES) {
    const full = path.join(root, file)
    if (!existsSync(full)) continue
    found.push(file)
    Object.assign(fromFiles, parseEnv(readFileSync(full, 'utf8')))
  }
  const env = { ...fromFiles }
  for (const name of Object.keys(fromFiles)) {
    const shell = process.env[name]
    if (shell) env[name] = shell
  }
  for (const name of Object.keys(process.env)) {
    if (!name.startsWith('EXPO_PUBLIC_') && !name.startsWith('SUPABASE_')) continue
    const shell = process.env[name]
    if (shell && env[name] === undefined) env[name] = shell
  }
  return { found, env }
}
