/**
 * Smoke test local (sans DB) : dispo séances + solde après renonciation / transfert.
 * Usage : node scripts/test-pack-abandon-transfer.mjs
 */

import assert from 'node:assert/strict';

function availableSessions(pack) {
  return Math.max(pack.total_sessions - pack.booked_sessions, 0);
}

function remainingAmount({ agreed_price, paid_amount, waived_amount }) {
  return Math.max(agreed_price - paid_amount - waived_amount, 0);
}

function afterTransfer(pack, count) {
  const available = availableSessions(pack);
  if (count < 1 || count > available) throw new Error('Transfert invalide');
  const holderTotal = pack.total_sessions - count;
  const holderAvailable = Math.max(holderTotal - pack.booked_sessions, 0);
  return {
    holder: { total_sessions: holderTotal, available: holderAvailable },
    beneficiary: { total_sessions: count, available: count, agreed_price: 0 },
  };
}

function afterAbandon(pack, waived) {
  const available = availableSessions(pack);
  const remaining = remainingAmount(pack);
  if (waived < 0 || waived > remaining) throw new Error('Renonciation invalide');
  if (waived === 0 && remaining > 0) throw new Error('Montant renoncé requis');
  return {
    status: 'abandoned',
    total_sessions: pack.total_sessions - available,
    remaining_amount: remaining - waived,
    waived_amount: pack.waived_amount + waived,
    paid_amount: pack.paid_amount,
  };
}

// Exemple Fouad : pack 12, 2 consommées, transfert 4 → 6 dispo titulaire, 4 bénéficiaire
const pack12 = { total_sessions: 12, booked_sessions: 2, used_sessions: 2 };
const t = afterTransfer(pack12, 4);
assert.equal(t.holder.available, 6);
assert.equal(t.beneficiary.available, 4);
assert.equal(t.beneficiary.agreed_price, 0);

let blocked = false;
try {
  afterTransfer(pack12, 11);
} catch {
  blocked = true;
}
assert.equal(blocked, true);

// Abandon : soldé partiel, renonciation du reste
const money = { agreed_price: 6000, paid_amount: 2000, waived_amount: 0, total_sessions: 10, booked_sessions: 3 };
const a = afterAbandon(money, 4000);
assert.equal(a.status, 'abandoned');
assert.equal(a.remaining_amount, 0);
assert.equal(a.waived_amount, 4000);
assert.equal(a.paid_amount, 2000); // CA encaissé intact
assert.equal(a.total_sessions, 3); // séances restantes gelées

blocked = false;
try {
  afterAbandon(money, 0);
} catch {
  blocked = true;
}
assert.equal(blocked, true);

console.log('OK — dispo transfert (12−2→4) et abandon/renonciation (hors CA) cohérents.');
