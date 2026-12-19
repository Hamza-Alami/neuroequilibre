/**
 * Lance Next.js contre .env.test.local sans modifier .env.local (production).
 * Les variables déjà présentes dans process.env ne sont pas écrasées par Next.
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const testEnvPath = join(root, '.env.test.local');
const prodEnvPath = join(root, '.env.local');

function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

if (!existsSync(testEnvPath)) {
  console.error(`Fichier manquant : ${testEnvPath}`);
  console.error('Copiez .env.test.local.example vers .env.test.local et renseignez un projet Supabase de TEST.');
  console.error('Ne modifiez pas .env.local.');
  process.exit(1);
}

const testEnv = parseEnv(readFileSync(testEnvPath, 'utf8'));
const required = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
for (const key of required) {
  if (!testEnv[key] || testEnv[key].includes('votre-')) {
    console.error(`Renseignez ${key} dans .env.test.local.`);
    process.exit(1);
  }
}

if (existsSync(prodEnvPath)) {
  const prodEnv = parseEnv(readFileSync(prodEnvPath, 'utf8'));
  const prodHost = hostOf(prodEnv.NEXT_PUBLIC_SUPABASE_URL || '');
  const testHost = hostOf(testEnv.NEXT_PUBLIC_SUPABASE_URL);
  if (prodHost && testHost && prodHost === testHost) {
    console.error('Refus : .env.test.local pointe vers le même projet Supabase que .env.local.');
    console.error('Créez un projet de test distinct. La production n’a pas été modifiée.');
    process.exit(1);
  }
}

console.log(`Mode test : Supabase ${hostOf(testEnv.NEXT_PUBLIC_SUPABASE_URL)} (fichier .env.test.local).`);
console.log('.env.local n’est pas modifié.');

const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['next', 'dev'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ...testEnv },
  shell: process.platform === 'win32',
});

child.on('exit', (code) => process.exit(code ?? 0));
