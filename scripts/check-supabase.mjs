import { execSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { isSecretSupabaseKey, publicSupabaseKey } from '../src/lib/supabase-key.ts'
import { loadProjectEnv } from './load-env.mjs'
import { deploySql } from './prepare-migrations.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { found, env } = loadProjectEnv(root)

const url = (env.EXPO_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim()
const rawKeys = [
  env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
].map((value) => value?.trim() ?? '').filter(Boolean)
const key = publicSupabaseKey(...rawKeys)

function fail(message) {
  console.error(message)
  process.exit(1)
}

if (!found.length) fail('No .env file is on disk.')
if (!url) fail('EXPO_PUBLIC_SUPABASE_URL is missing.')
if (rawKeys.some((value) => isSecretSupabaseKey(value))) {
  fail('A Supabase secret or service-role key is in the app env. Remove it and use the publishable key.')
}
if (!key) fail('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing.')

try {
  execSync('git check-ignore -q .env', { cwd: root, stdio: 'ignore' })
} catch {
  fail('.env is not gitignored.')
}
try {
  execSync('git ls-files --error-unmatch .env', { cwd: root, stdio: 'ignore' })
  fail('.env is tracked by git.')
} catch {
  // Ignored, as required.
}

const deployPath = path.join(root, 'supabase/deploy.sql')
if (!existsSync(deployPath) || readFileSync(deployPath, 'utf8') !== deploySql()) {
  fail('supabase/deploy.sql is missing or stale. Run npm run migrations:prepare.')
}

function walk(directory, foundFiles) {
  for (const entry of readdirSync(directory)) {
    if (entry === 'node_modules' || entry === '.expo' || entry === 'dist') continue
    const full = path.join(directory, entry)
    const info = statSync(full)
    if (info.isDirectory()) walk(full, foundFiles)
    else if (/\.(ts|tsx|js|mjs)$/.test(entry) && !entry.endsWith('.test.ts')) foundFiles.push(full)
  }
}

const sourceFiles = []
for (const directory of ['src', 'app']) walk(path.join(root, directory), sourceFiles)
sourceFiles.push(path.join(root, 'app.config.ts'))
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8')
  if (/sb_secret_[A-Za-z0-9]/.test(text)) fail(`${path.relative(root, file)} contains a Supabase secret key.`)
  const tokens = text.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? []
  if (tokens.some((token) => isSecretSupabaseKey(token))) {
    fail(`${path.relative(root, file)} contains a service-role JWT.`)
  }
}

let host = ''
try {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:') fail('Supabase URL is not https.')
  host = parsed.host
} catch {
  fail('Supabase URL is invalid.')
}

function safe(message) {
  return String(message).split(key).join('[key]').split(url).join('[project]')
}

const keyKind = key.startsWith('sb_publishable_') ? 'publishable' : 'anon'
console.log(`Project: ${host}`)
console.log(`Client key: ${keyKind}`)
console.log('.env is gitignored and no secret key is in the frontend.')

const headers = { apikey: key, Authorization: `Bearer ${key}` }
const locations = await fetch(`${url}/rest/v1/player_locations?select=user_id&limit=1`, { headers })
const locationText = await locations.text()
if (locations.ok) {
  let rows = []
  try {
    const parsed = JSON.parse(locationText)
    if (Array.isArray(parsed)) rows = parsed
  } catch {
    fail(`Location check returned an unreadable response (${locations.status}).`)
  }
  if (rows.length > 0) fail('The publishable key can read player locations. Row security is not in place.')
  console.log('Unauthenticated location read returned no rows.')
} else if (locations.status === 401 || locations.status === 403) {
  console.log(`Unauthenticated location read is denied (${locations.status}).`)
} else {
  console.log(`Locations are not readable yet (${locations.status}). Apply supabase/deploy.sql in the SQL editor.`)
}

const supabase = createClient(url, key, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
})
const signed = await supabase.auth.signInAnonymously()
if (signed.error || !signed.data.user) {
  fail(`Anonymous sign-in failed: ${safe(signed.error?.message ?? 'no user returned')}`)
}
console.log(`Anonymous sign-in succeeded. anonymous=${signed.data.user.is_anonymous === true}`)

const games = await supabase.from('games').select('id').limit(1)
if (games.error) {
  const missing = /schema cache|could not find the table|relation .* does not exist/i.test(games.error.message)
  if (missing) {
    console.log('Signed in, and the games table is not deployed yet. Run supabase/deploy.sql once in the SQL editor.')
    process.exit(0)
  }
  fail(`Database query failed: ${safe(games.error.message)}`)
}
console.log(`Database query succeeded. Visible games: ${games.data?.length ?? 0}`)
