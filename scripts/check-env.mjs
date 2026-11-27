import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSecretSupabaseKey, publicSupabaseKey } from '../src/lib/supabase-key.ts'
import { loadProjectEnv } from './load-env.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { found, env } = loadProjectEnv(root)

const url = (env.EXPO_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL)?.trim() ?? ''
const publishable = (env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)?.trim() ?? ''
const anon = env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? ''
const appUrl = env.EXPO_PUBLIC_APP_URL?.trim() ?? ''
const clientKey = publicSupabaseKey(publishable, anon)

const problems = []

if (!found.length) {
  problems.push('No .env file is on disk. Save the project URL and publishable key in .env at the repository root.')
}
if (!url || /YOUR_PROJECT/i.test(url)) problems.push('EXPO_PUBLIC_SUPABASE_URL is missing.')
if (!clientKey || /your-(publishable|anon)-key/i.test(clientKey)) {
  problems.push('Set EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, or the legacy EXPO_PUBLIC_SUPABASE_ANON_KEY.')
}
if ([publishable, anon].some((value) => value && isSecretSupabaseKey(value))) {
  problems.push('A Supabase secret or service-role key is in the app env. Remove it and use the publishable key.')
}
const appUrlWarning =
  !appUrl || /your-hunt-app/i.test(appUrl)
    ? 'EXPO_PUBLIC_APP_URL is not set. Invitation links use the current site origin until the deployed HTTPS address is added.'
    : ''

let ignoreLine = ''
try {
  ignoreLine = execSync('git check-ignore -v .env', { cwd: root, encoding: 'utf8' }).trim()
} catch {
  problems.push('.env is not gitignored.')
}
try {
  execSync('git ls-files --error-unmatch .env', { cwd: root, stdio: 'ignore' })
  problems.push('.env is tracked by git.')
} catch {
  // Untracked or ignored. That is the expected result.
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

const keyName = publishable
  ? 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'
  : 'EXPO_PUBLIC_SUPABASE_ANON_KEY'
console.log(`Environment files: ${found.join(', ')}`)
console.log(`Supabase client key: ${keyName}`)
console.log(ignoreLine)
if (appUrlWarning) console.log(appUrlWarning)
console.log('Public Supabase settings are present, and .env is gitignored.')
