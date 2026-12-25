/**
 * Démarre Next.js avec .env.test.local uniquement.
 * Refuse de démarrer si l'URL est la même que .env.local (production).
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function parseEnv(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

const testPath = resolve('.env.test.local');
const prodPath = resolve('.env.local');
if (!existsSync(testPath)) {
  console.error('Créez .env.test.local à partir de .env.test.local.example (clés du projet de TEST).');
  process.exit(1);
}
const testEnv = parseEnv(testPath);
const prodEnv = parseEnv(prodPath);
if (!testEnv.NEXT_PUBLIC_SUPABASE_URL || !testEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  console.error('.env.test.local doit contenir NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (prodEnv.NEXT_PUBLIC_SUPABASE_URL && prodEnv.NEXT_PUBLIC_SUPABASE_URL === testEnv.NEXT_PUBLIC_SUPABASE_URL) {
  console.error('Refus : .env.test.local pointe vers la même URL que .env.local (production).');
  process.exit(1);
}

const child = spawn('npx', ['next', 'dev'], {
  stdio: 'inherit',
  env: { ...process.env, ...testEnv },
  shell: true,
});
child.on('exit', (code) => process.exit(code ?? 0));
