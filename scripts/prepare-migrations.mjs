import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const MIGRATION_FILES = [
  '0001_schema.sql',
  '0002_engine.sql',
  '0003_api.sql',
  '0004_security.sql',
  '0005_members_rls.sql',
  '0006_powerups.sql',
  '0007_tag_expiry_message.sql',
  '0008_infection_live.sql',
  '0009_reliability.sql',
  '0010_location_lock_order.sql',
]

export function readMigrations() {
  return MIGRATION_FILES.map((file) => ({
    file,
    sql: readFileSync(path.join(root, 'supabase/migrations', file), 'utf8').trimEnd(),
  }))
}

export function deploySql() {
  const body = readMigrations()
    .map(({ file, sql }) => `-- ${file}\n${sql}`)
    .join('\n\n')
  return `-- HUNT database deployment.
-- Generated from supabase/migrations in filename order.
-- Run this entire file once in the Supabase SQL editor on a new project.
-- Regenerate with: npm run migrations:prepare

${body}
`
}

const AUTH_STUB = `
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid;
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
end $$;
grant authenticated to current_user;
grant anon to current_user;
grant usage on schema auth to authenticated, anon, public;
grant execute on function auth.uid() to authenticated, anon, public;
`

export async function applyMigrationsLocally() {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.waitReady
  try {
    await db.exec(AUTH_STUB)
    for (const { file, sql } of readMigrations()) {
      try {
        await db.exec(sql)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`${file} failed: ${message.split('\n')[0]}`)
      }
    }
  } finally {
    await db.close()
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const destination = path.join(root, 'supabase/deploy.sql')
  writeFileSync(destination, deploySql())
  await applyMigrationsLocally()
  console.log('Wrote supabase/deploy.sql')
  console.log(`Checked ${MIGRATION_FILES.join(', ')} on an empty local database. The live Supabase project was not changed.`)
}
