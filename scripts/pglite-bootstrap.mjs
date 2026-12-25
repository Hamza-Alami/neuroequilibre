/**
 * Base Postgres jetable (PGlite) : stubs auth/storage + schéma + migrations.
 * Aucune connexion à Supabase.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const STUBS = `

do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb
);

create or replace function auth.uid()
returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid
);
alter table storage.objects enable row level security;
`;

function sqlFile(rel) {
  return readFileSync(join(root, rel), 'utf8')
    .replace(/notify\s+pgrst[^;]*;/gi, '')
    .replace(/create extension if not exists pgcrypto;/gi, '');
}

export async function createTestDb({ through = '010' } = {}) {
  const db = new PGlite();
  await db.exec(STUBS);
  const files = [
    'supabase/schema.sql',
    'supabase/migrations/002_clients_packs_messages.sql',
    'supabase/migrations/003_client_gender.sql',
    'supabase/migrations/004_messages_i18n_receipts_invoices.sql',
    'supabase/migrations/005_charges.sql',
    'supabase/migrations/006_consultations.sql',
    'supabase/migrations/007_optional_date_of_birth.sql',
    'supabase/migrations/008_pack_abandon_transfer.sql',
  ];
  if (through >= '010') files.push('supabase/migrations/010_payment_edits_cash_transfers.sql');
  for (const file of files) {
    try {
      await db.exec(sqlFile(file));
    } catch (e) {
      e.message = `${file}: ${e.message}`;
      throw e;
    }
  }
  await db.exec(`
    grant usage on schema public to authenticated, anon;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant usage, select on all sequences in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
    grant select on storage.objects to authenticated;
    grant select on storage.buckets to authenticated;
    revoke insert, update, delete on public.cash_transfers from authenticated, anon;
    revoke insert, update, delete on public.cash_transfer_events from authenticated, anon;
    revoke insert, update, delete on public.pack_payment_edits from authenticated, anon;
    revoke insert, update, delete on public.pack_waivers from authenticated, anon;
    revoke insert, update, delete on public.pack_session_transfers from authenticated, anon;
    do $$
    declare r record;
    begin
      for r in
        select tablename from pg_tables where schemaname = 'public'
      loop
        execute format('alter table public.%I force row level security', r.tablename);
      end loop;
    end $$;
  `);
  return db;
}

export async function asUser(db, userId, fn) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false);`);
  await db.exec('set role authenticated;');
  try {
    return await fn();
  } finally {
    await db.exec('reset role;');
    await db.exec(`select set_config('request.jwt.claim.sub', '', false);`);
  }
}
