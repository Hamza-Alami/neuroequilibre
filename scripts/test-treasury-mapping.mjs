/**
 * Smoke test local (sans DB) : mapping des trois comptes et effet d'un transfert.
 * Usage : node scripts/test-treasury-mapping.mjs
 */
import assert from 'node:assert/strict';

function accountForPayment(method) {
  return method === 'especes' ? 'caisse' : 'banque';
}

function accountForCharge(method) {
  return method === 'caisse' ? 'caisse' : 'banque';
}

function balances({ payments, charges, transfers }) {
  const b = { caisse: 0, banque: 0, fouad: 0 };
  for (const p of payments) b[accountForPayment(p.method)] += p.amount;
  for (const c of charges) b[accountForCharge(c.payment_method)] -= c.amount;
  for (const t of transfers.filter((x) => x.status !== 'cancelled')) {
    b[t.from] -= t.amount;
    b[t.to] += t.amount;
  }
  const cash = b.caisse;
  const bank = b.banque;
  const fouad = b.fouad;
  const total = cash + bank + fouad;
  const ca = payments.reduce((s, p) => s + p.amount, 0);
  const expenses = charges.reduce((s, c) => s + c.amount, 0);
  return { ...b, cash, bank, fouad, total, ca, expenses, net: ca - expenses };
}

assert.equal(accountForPayment('especes'), 'caisse');
assert.equal(accountForPayment('carte'), 'banque');
assert.equal(accountForPayment('cheque'), 'banque');
assert.equal(accountForPayment('virement'), 'banque');
assert.equal(accountForPayment('autre'), 'banque');
assert.equal(accountForCharge('caisse'), 'caisse');
assert.equal(accountForCharge('carte_bancaire'), 'banque');
assert.equal(accountForCharge('application_bancaire'), 'banque');

const payments = [{ method: 'especes', amount: 5500 }];
const before = balances({ payments, charges: [], transfers: [] });
assert.equal(before.cash, 5500);
assert.equal(before.fouad, 0);
assert.equal(before.total, 5500);
assert.equal(before.ca, 5500);

const after = balances({
  payments,
  charges: [],
  transfers: [{ from: 'caisse', to: 'banque', amount: 5500, status: 'posted' }],
});
assert.equal(after.cash, 0);
assert.equal(after.bank, 5500);
assert.equal(after.total, 5500);
assert.equal(after.ca, before.ca);
assert.equal(after.net, before.net);

const toFouad = balances({
  payments,
  charges: [],
  transfers: [{ from: 'caisse', to: 'fouad', amount: 1500, status: 'posted' }],
});
assert.equal(toFouad.cash, 4000);
assert.equal(toFouad.fouad, 1500);
assert.equal(toFouad.total, 5500);

const edited = balances({
  payments: [{ method: 'carte', amount: 5000 }],
  charges: [],
  transfers: [],
});
assert.equal(edited.cash, 0);
assert.equal(edited.bank, 5000);
assert.equal(edited.ca, 5000);

const mixed = balances({
  payments: [
    { method: 'cheque', amount: 800 },
    { method: 'virement', amount: 200 },
    { method: 'autre', amount: 100 },
  ],
  charges: [
    { payment_method: 'carte_bancaire', amount: 50 },
    { payment_method: 'application_bancaire', amount: 25 },
    { payment_method: 'caisse', amount: 10 },
  ],
  transfers: [],
});
assert.equal(mixed.cash, -10);
assert.equal(mixed.bank, 1025);
assert.equal(mixed.fouad, 0);
assert.equal(mixed.total, 1015);

console.log('OK  mapping trésorerie et indicateurs');
