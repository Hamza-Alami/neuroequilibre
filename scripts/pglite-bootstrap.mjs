/**
 * Base Postgres jetable (PGlite) : schéma initial + migrations 002–009.
 * Stubs auth/storage pour coller à Supabase. Aucune connexion distante.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const AUTH_STORAGE_STUBS = `
create schema if not exists auth;
create schema if not exists storage;

do $$ begin
  create role anon nologin;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role authenticated nologin;
exception when duplicate_object then null;
end $$;
do $$ begin
  create role service_role nologin bypassrls;
exception when duplicate_object then null;
end $$;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  raw_app_meta_data jsonb not null default '{}'::jsonb
);

create or replace function auth.uid()
returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create or replace function auth.role()
returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated');
$$;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner_id text
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  path_tokens text[],
  version text,
  owner_id text,
  user_metadata jsonb
);

alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;

grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;
`;

const SQL_FILES = [
  'supabase/schema.sql',
  'supabase/migrations/002_clients_packs_messages.sql',
  'supabase/migrations/003_client_gender.sql',
  'supabase/migrations/004_messages_i18n_receipts_invoices.sql',
  'supabase/migrations/005_charges.sql',
  'supabase/migrations/006_consultations.sql',
  'supabase/migrations/007_optional_date_of_birth.sql',
  'supabase/migrations/008_pack_abandon_transfer.sql',
  'supabase/migrations/009_activities_practitioners.sql',
];

function stripUnsupported(sql) {
  return sql
    .replace(/create extension if not exists pgcrypto;/gi, '-- pgcrypto not required (gen_random_uuid is built-in)')
    .replace(/notify pgrst, 'reload schema';/gi, '');
}

export async function createTestDb({ through = '009' } = {}) {
  const db = new PGlite();
  await db.exec(AUTH_STORAGE_STUBS);
  for (const rel of SQL_FILES) {
    if (through === '008' && rel.includes('009_')) break;
    const sql = stripUnsupported(readFileSync(join(root, rel), 'utf8'));
    try {
      await db.exec(sql);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`Échec ${rel}: ${message}`);
    }
  }
  await grantAppPrivileges(db);
  return db;
}

async function grantAppPrivileges(db) {
  await db.exec(`
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant usage, select on all sequences in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;
    grant select on storage.buckets to authenticated;
  `);
  const practitioners = await db.query(`select to_regclass('public.practitioners') as t`);
  if (practitioners.rows[0]?.t) {
    await db.exec(`
      revoke select on public.practitioners from authenticated;
      grant select (
        id, gender, last_name, first_name, phone, email, address, profession, specialties,
        qualifications, availability, started_on, ended_on, is_active, created_at, updated_at
      ) on public.practitioners to authenticated;
    `);
  }
}

export async function asUser(db, userId, role = 'authenticated') {
  await db.exec(`
    select set_config('request.jwt.claim.sub', '${userId}', false);
    select set_config('request.jwt.claim.role', '${role}', false);
    set role ${role};
  `);
}

export async function asSuperuser(db) {
  await db.exec(`
    reset role;
    select set_config('request.jwt.claim.sub', '', false);
  `);
}

export async function seedUsers(db) {
  const adminId = '11111111-1111-1111-1111-111111111111';
  const managerId = '22222222-2222-2222-2222-222222222222';
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
    values
      ('${adminId}', 'admin@test.local', '{"full_name":"Admin Test"}', '{"role":"admin"}'),
      ('${managerId}', 'manager@test.local', '{"full_name":"Manager Test"}', '{"role":"manager"}');
  `);
  return { adminId, managerId };
}

if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/')}` || process.argv[1]?.endsWith('pglite-bootstrap.mjs')) {
  const db = await createTestDb();
  const users = await seedUsers(db);
  const acts = await db.query('select code, name from public.activities order by sort_order');
  console.log('bootstrap ok', { users, activities: acts.rows });
  await db.close();
}
