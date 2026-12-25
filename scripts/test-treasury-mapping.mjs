/**
 * Smoke test local (sans DB) : mapping des canaux et effet d'un transfert.
 * Usage : node scripts/test-treasury-mapping.mjs
 */
import assert from 'node:assert/strict';

function accountForPayment(method) {
  if (method === 'especes') return 'caisse';
  if (method === 'carte') return 'carte';
  if (method === 'virement') return 'application';
  return 'autres';
}

function balances({ payments, charges, transfers }) {
  const b = { caisse: 0, carte: 0, application: 0, autres: 0 };
  for (const p of payments) b[accountForPayment(p.method)] += p.amount;
  for (const c of charges) {
    const acc = c.payment_method === 'caisse' ? 'caisse' : c.payment_method === 'carte_bancaire' ? 'carte' : 'application';
    b[acc] -= c.amount;
  }
  for (const t of transfers.filter((x) => x.status !== 'cancelled')) {
    b[t.from] -= t.amount;
    b[t.to] += t.amount;
  }
  const cash = b.caisse;
  const bank = b.carte + b.application;
  const total = cash + bank + b.autres;
  const ca = payments.reduce((s, p) => s + p.amount, 0);
  const expenses = charges.reduce((s, c) => s + c.amount, 0);
  return { ...b, cash, bank, total, ca, expenses, net: ca - expenses };
}

const payments = [{ method: 'especes', amount: 5500 }];
const before = balances({ payments, charges: [], transfers: [] });
assert.equal(before.cash, 5500);
assert.equal(before.total, 5500);
assert.equal(before.ca, 5500);

const after = balances({
  payments,
  charges: [],
  transfers: [{ from: 'caisse', to: 'carte', amount: 5500, status: 'posted' }],
});
assert.equal(after.cash, 0);
assert.equal(after.bank, 5500);
assert.equal(after.total, 5500);
assert.equal(after.ca, before.ca);
assert.equal(after.net, before.net);

const edited = balances({
  payments: [{ method: 'carte', amount: 5000 }],
  charges: [],
  transfers: [],
});
assert.equal(edited.cash, 0);
assert.equal(edited.bank, 5000);
assert.equal(edited.ca, 5000);

console.log('OK  mapping trésorerie et indicateurs');
