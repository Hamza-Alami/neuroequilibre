/**
 * Smoke test local (sans DB) : filtre Anniversaires + normalisation DOB.
 * Usage : node scripts/test-optional-dob.mjs
 */

import assert from 'node:assert/strict';

// Contrat filtre Anniversaires + normalisation (sans appeler Supabase).

function upcomingBirthdaysFilter(clients) {
  return clients.filter(
    (c) => Boolean(c.date_of_birth && /^\d{4}-\d{2}-\d{2}/.test(c.date_of_birth))
  );
}

function normalizeDateOfBirth(value, today = '2026-05-01') {
  const trimmed = value?.trim?.() || (value && String(value).trim()) || null;
  if (!trimmed) return null;
  if (trimmed > today) throw new Error('La date de naissance ne peut pas être dans le futur.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) throw new Error('Date de naissance invalide.');
  return trimmed;
}

const withDob = { first_name: 'A', last_name: 'Avec', date_of_birth: '1990-03-15' };
const withoutDob = { first_name: 'B', last_name: 'Sans', date_of_birth: null };
const emptyDob = { first_name: 'C', last_name: 'Vide', date_of_birth: '' };
const bad = { first_name: 'D', last_name: 'Bad', date_of_birth: 'not-a-date' };

const filtered = upcomingBirthdaysFilter([withDob, withoutDob, emptyDob, bad]);
assert.equal(filtered.length, 1);
assert.equal(filtered[0].first_name, 'A');

assert.equal(normalizeDateOfBirth(null), null);
assert.equal(normalizeDateOfBirth(''), null);
assert.equal(normalizeDateOfBirth('   '), null);
assert.equal(normalizeDateOfBirth('1990-03-15'), '1990-03-15');

let threw = false;
try {
  normalizeDateOfBirth('2099-01-01');
} catch {
  threw = true;
}
assert.equal(threw, true);

console.log('OK — filtre Anniversaires exclut NULL/vide/invalide ; normalisation vide→NULL.');
