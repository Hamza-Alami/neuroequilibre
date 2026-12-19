/**
 * Smoke tests locaux (sans DB) : couleurs, FIFO pack, rémunération, double règlement.
 * Usage : node scripts/test-activities-practitioners.mjs
 */
import assert from 'node:assert/strict';

function planningColor(kind, type, status) {
  const cancelledConsult = type === 'consultation' && (status === 'cancelled' || status === 'no_show');
  if (cancelledConsult) return 'orange';
  if (type === 'consultation') return kind === 'neurofeedback' ? 'bleu' : 'mauve';
  if (status === 'cancelled') return kind === 'neurofeedback' ? 'vert-barre' : 'rose-barre';
  return kind === 'neurofeedback' ? 'vert' : 'rose';
}

assert.equal(planningColor('neurofeedback', 'consultation', 'scheduled'), 'bleu');
assert.equal(planningColor('neurofeedback', 'session', 'scheduled'), 'vert');
assert.equal(planningColor('accompagnement', 'consultation', 'scheduled'), 'mauve');
assert.equal(planningColor('accompagnement', 'session', 'scheduled'), 'rose');
assert.equal(planningColor('accompagnement', 'consultation', 'no_show'), 'orange');
assert.equal(planningColor('neurofeedback', 'session', 'cancelled'), 'vert-barre');
assert.equal(planningColor('accompagnement', 'session', 'cancelled'), 'rose-barre');

function unitPrice(agreed, sessionCount, offered) {
  const total = sessionCount + offered;
  return total <= 0 ? 0 : Math.round((agreed / total) * 100) / 100;
}

function fifoCovered({ paid, agreed, sessionCount, offered, rank }) {
  const unit = unitPrice(agreed, sessionCount, offered);
  const needed = Math.round(unit * rank * 100) / 100;
  return paid + 0.001 >= needed;
}

// Pack 4 à 2000, 1re séance réalisée, acompte 500 → couverte ; 2e séance non couverte.
assert.equal(unitPrice(2000, 4, 0), 500);
assert.equal(fifoCovered({ paid: 500, agreed: 2000, sessionCount: 4, offered: 0, rank: 1 }), true);
assert.equal(fifoCovered({ paid: 500, agreed: 2000, sessionCount: 4, offered: 0, rank: 2 }), false);
// Pack 12 à 5500 + 1 offerte : 13 séances.
assert.equal(unitPrice(5500, 12, 1), 423.08);
assert.equal(fifoCovered({ paid: 0, agreed: 5500, sessionCount: 12, offered: 1, rank: 1 }), false);

function compensation(clientAmount, mode, value) {
  return mode === 'percent' ? Math.round(clientAmount * value) / 100 : value;
}
assert.equal(compensation(300, 'percent', 50), 150);
assert.equal(compensation(300, 'fixed', 200), 200);
assert.equal(compensation(423.08, 'percent', 50), 211.54);

function settle(already, sessionId) {
  if (already.has(sessionId)) throw new Error('déjà réglée');
  already.add(sessionId);
}
const paidSessions = new Set();
settle(paidSessions, 's1');
let blocked = false;
try {
  settle(paidSessions, 's1');
} catch {
  blocked = true;
}
assert.equal(blocked, true);

function individualCovered(price, paid) {
  return price > 0 && paid >= price;
}
assert.equal(individualCovered(600, 0), false);
assert.equal(individualCovered(600, 600), true);
assert.equal(individualCovered(0, 0), false);

console.log('OK test-activities-practitioners');
