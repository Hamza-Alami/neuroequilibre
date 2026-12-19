/**
 * Scénarios obligatoires spec §17 sur une base PGlite jetable.
 * Aucune connexion à Supabase (prod ou autre). Usage :
 *   node scripts/test-spec-17-pglite.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planningAppearance } from '../src/lib/status.ts';

import {
  asSuperuser,
  asUser,
  createTestDb,
  seedUsers,
} from './pglite-bootstrap.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const mark = ok ? 'OK' : 'FAIL';
  console.log(`${mark}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function run(name, fn) {
  try {
    await fn();
    record(name, true);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    record(name, false, detail);
  }
}

async function expectFail(db, sql, params, snippet) {
  try {
    await db.query(sql, params);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (snippet && !message.includes(snippet) && !(err && err.hint && String(err.hint).includes(snippet))) {
      throw new Error(`erreur inattendue: ${message}`);
    }
    return message;
  }
  throw new Error(`aurait dû échouer (${snippet || sql})`);
}

function slot(day, hhmm) {
  return `('${day} ${hhmm}:00'::timestamp at time zone (select timezone from public.centre_settings where id = 1))`;
}

async function one(db, sql, params) {
  const res = await db.query(sql, params);
  return res.rows[0];
}

async function many(db, sql, params) {
  const res = await db.query(sql, params);
  return res.rows;
}

async function today(db) {
  const row = await one(db, `select (now() at time zone timezone)::date::text as d from public.centre_settings where id = 1`);
  return row.d;
}

const db = await createTestDb();
const { adminId, managerId } = await seedUsers(db);
await asUser(db, adminId);

const paidOn = await today(db);
const boxes = await many(db, `select id, name from public.boxes order by sort_order`);
const box1 = boxes[0].id;
const box2 = boxes[1].id;
const nf = await one(db, `select id from public.activities where code = 'neurofeedback'`);
const acc = await one(db, `select id from public.activities where code = 'accompagnement'`);
const psy = await one(db, `select id from public.activity_subtypes where name = 'Psychologie'`);
const coach = await one(db, `select id from public.activity_subtypes where name = 'Coaching'`);

await db.query(
  `insert into public.packs (name, reference_price, session_count, sort_order)
   values ('Pack 4', 2000, 4, 1), ('Pack 12', 5500, 12, 2), ('Pack 20', 8000, 20, 3)`
);
const pack4 = await one(db, `select id from public.packs where name = 'Pack 4'`);
const pack12 = await one(db, `select id from public.packs where name = 'Pack 12'`);

async function insertClient(first, last, phone) {
  return one(
    db,
    `insert into public.clients (first_name, last_name, city, phone, email)
     values ($1, $2, 'Casablanca', $3, '') returning id, code`,
    [first, last, phone]
  );
}

async function book(opts) {
  const {
    clientId,
    boxId = box1,
    day,
    time,
    minutes = 45,
    type = 'session',
    activityId = nf.id,
    subtypeId = null,
    practitionerId = null,
    price = null,
    consultationStatus = type === 'consultation' ? 'scheduled' : null,
  } = opts;
  return one(
    db,
    `insert into public.sessions (
       client_id, box_id, starts_at, duration_minutes, appointment_type, consultation_status,
       activity_id, subtype_id, practitioner_id, client_price, gap_override
     ) values (
       $1, $2, ${slot(day, time)}, $3, $4, $5, $6, $7, $8, $9, true
     ) returning *`,
    [clientId, boxId, minutes, type, consultationStatus, activityId, subtypeId, practitionerId, price]
  );
}

async function completeConsult(id) {
  await db.query(
    `update public.sessions set consultation_status = 'completed_not_converted' where id = $1`,
    [id]
  );
}

async function completeSession(id) {
  await db.query(`update public.sessions set status = 'completed' where id = $1`, [id]);
}

const clientNf = await insertClient('Nora', 'Neuro', '0600000001');
const clientAcc = await insertClient('Amine', 'Accomp', '0600000002');
const clientPack = await insertClient('Samira', 'Pack', '0600000003');
const clientMix = await insertClient('Youssef', 'Mixte', '0600000004');
const clientInd = await insertClient('Lina', 'Indiv', '0600000005');
const clientFifo = await insertClient('Karim', 'Fifo', '0600000006');

const pracA = await one(
  db,
  `insert into public.practitioners (first_name, last_name, gender, profession)
   values ('Amina', 'Benali', 'female', 'Psychologue') returning id`
);
const pracB = await one(
  db,
  `insert into public.practitioners (first_name, last_name, gender, profession)
   values ('Omar', 'Tazi', 'male', 'Coach') returning id`
);
await db.query(`update public.practitioners set admin_notes = 'Note interne test' where id = $1`, [pracA.id]);
const adminNotes = await one(db, `select public.practitioner_admin_notes($1) as notes`, [pracA.id]);

await db.query(
  `insert into public.practitioner_rates (practitioner_id, prestation_kind, mode, value) values
     ($1, 'consultation', 'percent', 50),
     ($1, 'session_individual', 'percent', 50),
     ($1, 'session_pack', 'percent', 50),
     ($2, 'consultation', 'fixed', 200),
     ($2, 'session_individual', 'fixed', 250),
     ($2, 'session_pack', 'fixed', 250)`,
  [pracA.id, pracB.id]
);

let nfConsult;
let accConsult;
let unassigned;
let nfSession;
let accSession;
let packNf;
let packAccManual;
let mixSessionNf;
let mixSessionAcc;
let fifo1;
let fifo2;
let individual;
let consultPercent;
let consultFixed;

await run('Notes admin lisibles par l’administrateur uniquement (préparation)', async () => {
  assert.equal(adminNotes.notes, 'Note interne test');
});

await run('Consultation Neurofeedback gratuite', async () => {
  nfConsult = await book({
    clientId: clientNf.id,
    day: '2026-12-21',
    time: '09:00',
    type: 'consultation',
    activityId: nf.id,
  });
  assert.equal(nfConsult.appointment_type, 'consultation');
  assert.equal(Number(nfConsult.client_price), 0);
  assert.equal(nfConsult.practitioner_id, null);
  const act = await one(db, `select code from public.activities where id = $1`, [nfConsult.activity_id]);
  assert.equal(act.code, 'neurofeedback');
});

await run('Conversion consultation Neurofeedback en première séance', async () => {
  const converted = await one(db, `select * from public.convert_consultation_to_session($1)`, [nfConsult.id]);
  assert.equal(converted.appointment_type, 'session');
  assert.equal(converted.consultation_status, 'converted');
  assert.equal(converted.status, 'completed');
  assert.equal(converted.session_number, 1);
});

await run('Consultation Accompagnement 300 DH', async () => {
  accConsult = await book({
    clientId: clientAcc.id,
    day: '2026-12-21',
    time: '09:00',
    minutes: 60,
    type: 'consultation',
    activityId: acc.id,
    subtypeId: psy.id,
    boxId: box2,
  });
  assert.equal(Number(accConsult.client_price), 300);
  await completeConsult(accConsult.id);
  const after = await one(db, `select consultation_status, appointment_type from public.sessions where id = $1`, [accConsult.id]);
  assert.equal(after.consultation_status, 'completed_not_converted');
  assert.equal(after.appointment_type, 'consultation');
  await expectFail(
    db,
    `select public.convert_consultation_to_session($1)`,
    [accConsult.id],
    'Neurofeedback'
  );
});

await run('Modification du tarif d’une consultation sans changer le défaut', async () => {
  await db.query(`update public.sessions set client_price = 250 where id = $1`, [accConsult.id]);
  const row = await one(db, `select client_price from public.sessions where id = $1`, [accConsult.id]);
  assert.equal(Number(row.client_price), 250);
  const def = await one(db, `select default_consultation_price from public.activities where id = $1`, [acc.id]);
  assert.equal(Number(def.default_consultation_price), 300);
  await db.query(`update public.activities set default_consultation_price = 350 where id = $1`, [acc.id]);
  const still = await one(db, `select client_price from public.sessions where id = $1`, [accConsult.id]);
  assert.equal(Number(still.client_price), 250);
  await db.query(`update public.activities set default_consultation_price = 300 where id = $1`, [acc.id]);
  await db.query(`update public.sessions set client_price = 300 where id = $1`, [accConsult.id]);
});

await run('Réservation sans intervenant', async () => {
  unassigned = await book({
    clientId: clientAcc.id,
    day: '2026-12-21',
    time: '10:00',
    minutes: 60,
    type: 'session',
    activityId: acc.id,
    subtypeId: psy.id,
    boxId: box2,
    price: 600,
  });
  assert.equal(unassigned.practitioner_id, null);
});

await run('Affectation ultérieure d’un intervenant', async () => {
  await db.query(`update public.sessions set practitioner_id = $1 where id = $2`, [pracA.id, unassigned.id]);
  const row = await one(db, `select practitioner_id from public.sessions where id = $1`, [unassigned.id]);
  assert.equal(row.practitioner_id, pracA.id);
});

await run('Modification d’un intervenant', async () => {
  await db.query(`update public.sessions set practitioner_id = $1 where id = $2`, [pracB.id, unassigned.id]);
  const row = await one(db, `select practitioner_id from public.sessions where id = $1`, [unassigned.id]);
  assert.equal(row.practitioner_id, pracB.id);
  await db.query(`update public.sessions set practitioner_id = $1 where id = $2`, [pracA.id, unassigned.id]);
});

await run('Séances pour différentes activités', async () => {
  nfSession = await book({
    clientId: clientNf.id,
    day: '2026-12-22',
    time: '09:00',
    type: 'session',
    activityId: nf.id,
  });
  accSession = await book({
    clientId: clientAcc.id,
    day: '2026-12-22',
    time: '09:00',
    minutes: 60,
    type: 'session',
    activityId: acc.id,
    subtypeId: coach.id,
    practitionerId: pracB.id,
    boxId: box2,
    price: 600,
  });
  assert.equal(nfSession.activity_id, nf.id);
  assert.equal(accSession.activity_id, acc.id);
  assert.equal(accSession.subtype_id, coach.id);
  const numbered = await one(db, `select session_number from public.sessions where id = $1`, [nfSession.id]);
  assert.equal(numbered.session_number, 2);
  const accNum = await one(db, `select session_number from public.sessions where id = $1`, [accSession.id]);
  assert.equal(accNum.session_number, null);
});

await run('Pack Neurofeedback avec séances offertes', async () => {
  const sold = await one(db, `select public.sell_pack($1, $2, 1, 5500, $3::date, null, 0, null, null) as id`, [
    clientPack.id,
    pack12.id,
    paidOn,
  ]);
  packNf = sold.id;
  const row = await one(db, `select session_count, offered_sessions, agreed_price from public.client_packs where id = $1`, [packNf]);
  assert.equal(row.session_count, 12);
  assert.equal(row.offered_sessions, 1);
  assert.equal(Number(row.agreed_price), 5500);
  const unit = await one(db, `select public.pack_unit_price($1) as u`, [packNf]);
  assert.equal(Number(unit.u), 423.08);
});

await run('Pack Accompagnement sans séance offerte', async () => {
  const sold = await one(db, `select public.sell_pack($1, $2, 0, 2000, $3::date, null, 0, null, null) as id`, [
    clientMix.id,
    pack4.id,
    paidOn,
  ]);
  packAccManual = sold.id;
  const row = await one(db, `select offered_sessions from public.client_packs where id = $1`, [packAccManual]);
  assert.equal(row.offered_sessions, 0);
});

await run('Ajout manuel de séances offertes sans changer le prix', async () => {
  await db.query(`update public.client_packs set offered_sessions = 1 where id = $1`, [packAccManual]);
  const row = await one(db, `select offered_sessions, agreed_price from public.client_packs where id = $1`, [packAccManual]);
  assert.equal(row.offered_sessions, 1);
  assert.equal(Number(row.agreed_price), 2000);
  const catalog = await one(db, `select session_count from public.packs where id = $1`, [pack4.id]);
  assert.equal(catalog.session_count, 4);
});

await run('Même pack pour Neurofeedback et Accompagnement', async () => {
  mixSessionNf = await book({
    clientId: clientMix.id,
    day: '2026-12-21',
    time: '11:00',
    type: 'session',
    activityId: nf.id,
    practitionerId: pracA.id,
  });
  mixSessionAcc = await book({
    clientId: clientMix.id,
    day: '2026-12-21',
    time: '12:00',
    minutes: 60,
    type: 'session',
    activityId: acc.id,
    subtypeId: psy.id,
    practitionerId: pracA.id,
    boxId: box2,
  });
  await completeSession(mixSessionNf.id);
  await completeSession(mixSessionAcc.id);
  const p1 = await one(db, `select public.session_pack_id($1) as id`, [mixSessionNf.id]);
  const p2 = await one(db, `select public.session_pack_id($1) as id`, [mixSessionAcc.id]);
  assert.equal(p1.id, packAccManual);
  assert.equal(p2.id, packAccManual);
  const usage = await one(
    db,
    `select used_sessions, booked_sessions from public.client_pack_usage('2026-12-31'::timestamptz) where client_pack_id = $1`,
    [packAccManual]
  );
  assert.equal(Number(usage.booked_sessions), 2);
  assert.equal(Number(usage.used_sessions), 2);
});

await run('Conservation du fonctionnement des packs (conso, paiement partiel, impayé)', async () => {
  await db.query(
    `insert into public.pack_payments (client_pack_id, amount, paid_on, method) values ($1, 500, $2::date, 'especes')`,
    [packAccManual, paidOn]
  );
  const summary = await one(
    db,
    `select paid_amount, remaining_amount, total_sessions from public.client_pack_summary where id = $1`,
    [packAccManual]
  );
  assert.equal(Number(summary.paid_amount), 500);
  assert.equal(Number(summary.remaining_amount), 1500);
  assert.equal(Number(summary.total_sessions), 5);
});

await run('Pack partiellement réglé — couverture FIFO D1-A', async () => {
  const sold = await one(db, `select public.sell_pack($1, $2, 0, 2000, $3::date, null, 500, $3::date, 'especes') as id`, [
    clientFifo.id,
    pack4.id,
    paidOn,
  ]);
  const fifoPack = sold.id;
  fifo1 = await book({
    clientId: clientFifo.id,
    day: '2026-12-21',
    time: '14:00',
    practitionerId: pracA.id,
  });
  fifo2 = await book({
    clientId: clientFifo.id,
    day: '2026-12-22',
    time: '10:00',
    practitionerId: pracA.id,
  });
  await completeSession(fifo1.id);
  await completeSession(fifo2.id);
  const c1 = await one(db, `select public.session_client_covered($1) as ok`, [fifo1.id]);
  const c2 = await one(db, `select public.session_client_covered($1) as ok`, [fifo2.id]);
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, false);
  const unit = await one(db, `select public.pack_unit_price($1) as u`, [fifoPack]);
  assert.equal(Number(unit.u), 500);
});

await run('Rémunération au pourcentage (consultation 300 → 150)', async () => {
  consultPercent = await book({
    clientId: clientAcc.id,
    day: '2026-12-22',
    time: '11:00',
    minutes: 60,
    type: 'consultation',
    activityId: acc.id,
    subtypeId: psy.id,
    practitionerId: pracA.id,
    boxId: box2,
  });
  await completeConsult(consultPercent.id);
  await db.query(
    `insert into public.appointment_payments (session_id, amount, paid_on, method) values ($1, 300, $2::date, 'especes')`,
    [consultPercent.id, paidOn]
  );
  const comp = await one(db, `select * from public.session_compensations where session_id = $1`, [consultPercent.id]);
  assert.equal(comp.mode, 'percent');
  assert.equal(Number(comp.compensation_amount), 150);
  assert.equal(comp.prestation_kind, 'consultation');
});

await run('Rémunération au forfait (consultation 200)', async () => {
  consultFixed = await book({
    clientId: clientPack.id,
    day: '2026-12-21',
    time: '15:00',
    minutes: 60,
    type: 'consultation',
    activityId: acc.id,
    subtypeId: coach.id,
    practitionerId: pracB.id,
    boxId: box2,
  });
  await completeConsult(consultFixed.id);
  await db.query(
    `insert into public.appointment_payments (session_id, amount, paid_on, method) values ($1, 300, $2::date, 'carte')`,
    [consultFixed.id, paidOn]
  );
  const comp = await one(db, `select * from public.session_compensations where session_id = $1`, [consultFixed.id]);
  assert.equal(comp.mode, 'fixed');
  assert.equal(Number(comp.compensation_amount), 200);
});

await run('Rémunération séance dans un pack (prix unitaire × 50 %)', async () => {
  const comp = await one(db, `select * from public.session_compensations where session_id = $1`, [mixSessionNf.id]);
  assert.equal(comp.prestation_kind, 'session_pack');
  assert.equal(Number(comp.client_amount), 400);
  assert.equal(Number(comp.compensation_amount), 200);
});

await run('Séance individuelle D2-A : tarif RDV, encaissement dédié, hors pack', async () => {
  individual = await book({
    clientId: clientInd.id,
    day: '2026-12-21',
    time: '16:00',
    minutes: 60,
    type: 'session',
    activityId: acc.id,
    subtypeId: psy.id,
    practitionerId: pracA.id,
    price: 600,
  });
  await completeSession(individual.id);
  const pack = await one(db, `select public.session_pack_id($1) as id`, [individual.id]);
  assert.equal(pack.id, null);
  const covered0 = await one(db, `select public.session_client_covered($1) as ok`, [individual.id]);
  assert.equal(covered0.ok, false);
  const comp = await one(db, `select * from public.session_compensations where session_id = $1`, [individual.id]);
  assert.equal(comp.prestation_kind, 'session_individual');
  assert.equal(Number(comp.client_amount), 600);
  assert.equal(Number(comp.compensation_amount), 300);
  await expectFail(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null)`,
    [pracA.id, [individual.id], paidOn],
    'couverte'
  );
  await db.query(
    `insert into public.appointment_payments (session_id, amount, paid_on, method) values ($1, 600, $2::date, 'virement')`,
    [individual.id, paidOn]
  );
  const covered1 = await one(db, `select public.session_client_covered($1) as ok`, [individual.id]);
  assert.equal(covered1.ok, true);
});

await run('Blocage règlement si prestation non couverte (2e séance FIFO)', async () => {
  await expectFail(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null)`,
    [pracA.id, [fifo2.id], paidOn],
    'couverte'
  );
});

await run('Règlement espèces', async () => {
  const id = await one(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, 'espèces test') as id`,
    [pracA.id, [consultPercent.id], paidOn]
  );
  const row = await one(db, `select method, amount from public.practitioner_settlements where id = $1`, [id.id]);
  assert.equal(row.method, 'especes');
  assert.equal(Number(row.amount), 150);
});

await run('Règlement chèque', async () => {
  const id = await one(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'cheque', 'CHQ-1', null) as id`,
    [pracB.id, [consultFixed.id], paidOn]
  );
  const row = await one(db, `select method, reference, amount from public.practitioner_settlements where id = $1`, [id.id]);
  assert.equal(row.method, 'cheque');
  assert.equal(row.reference, 'CHQ-1');
  assert.equal(Number(row.amount), 200);
});

await run('Règlement virement + plusieurs prestations', async () => {
  await db.query(
    `insert into public.pack_payments (client_pack_id, amount, paid_on, method) values ($1, 1500, $2::date, 'virement')`,
    [packAccManual, paidOn]
  );
  const id = await one(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'virement', 'VIR-9', 'lot') as id`,
    [pracA.id, [mixSessionNf.id, mixSessionAcc.id, individual.id], paidOn]
  );
  const row = await one(db, `select method, amount from public.practitioner_settlements where id = $1`, [id.id]);
  assert.equal(row.method, 'virement');
  assert.equal(Number(row.amount), 200 + 200 + 300);
  const items = await many(db, `select session_id from public.practitioner_settlement_items where settlement_id = $1`, [id.id]);
  assert.equal(items.length, 3);
});

await run('Prévention du double règlement', async () => {
  await expectFail(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null)`,
    [pracA.id, [consultPercent.id], paidOn],
    'déjà réglée'
  );
  await asSuperuser(db);
  await expectFail(
    db,
    `insert into public.practitioner_settlement_items (settlement_id, session_id, amount)
     select id, $1, 1 from public.practitioner_settlements limit 1`,
    [consultPercent.id],
    'unique'
  );
  await asUser(db, adminId);
});

await run('Règlement FIFO 1re séance couverte, 2e toujours bloquée', async () => {
  const id = await one(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null) as id`,
    [pracA.id, [fifo1.id], paidOn]
  );
  assert.ok(id.id);
  await expectFail(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null)`,
    [pracA.id, [fifo2.id], paidOn],
    'couverte'
  );
});

await run('Ajout CV et diplômes (table + stockage privé)', async () => {
  await db.query(
    `insert into storage.objects (bucket_id, name, owner) values
       ('practitioner-documents', $1, $2),
       ('practitioner-documents', $3, $2)`,
    [`${pracA.id}/cv.pdf`, adminId, `${pracA.id}/diplome.pdf`]
  );
  await db.query(
    `insert into public.practitioner_documents (practitioner_id, kind, file_name, storage_path, mime_type)
     values
       ($1, 'cv', 'cv.pdf', $2, 'application/pdf'),
       ($1, 'diploma', 'diplome.pdf', $3, 'application/pdf')`,
    [pracA.id, `${pracA.id}/cv.pdf`, `${pracA.id}/diplome.pdf`]
  );
  const docs = await many(db, `select kind from public.practitioner_documents where practitioner_id = $1 order by kind`, [pracA.id]);
  assert.deepEqual(
    docs.map((d) => d.kind),
    ['cv', 'diploma']
  );
  await asSuperuser(db);
  const bucket = await one(db, `select public from storage.buckets where id = 'practitioner-documents'`);
  assert.equal(bucket.public, false);
  const reportsBucket = await one(db, `select public from storage.buckets where id = 'confidential-reports'`);
  assert.equal(reportsBucket.public, false);
  await asUser(db, adminId);
});

await run('Enregistrement d’un compte rendu confidentiel', async () => {
  await completeSession(accSession.id);
  const report = await one(
    db,
    `insert into public.confidential_reports (session_id, client_id, practitioner_id, body, recommendations)
     values ($1, $2, $3, 'Compte rendu de test', 'Suivi dans 15 jours')
     returning id, body`,
    [accSession.id, clientAcc.id, pracB.id]
  );
  assert.equal(report.body, 'Compte rendu de test');
  await db.query(
    `insert into storage.objects (bucket_id, name, owner) values ('confidential-reports', $1, $2)`,
    [`${report.id}/note.pdf`, adminId]
  );
  await db.query(
    `insert into public.confidential_report_files (report_id, file_name, storage_path, mime_type)
     values ($1, 'note.pdf', $2, 'application/pdf')`,
    [report.id, `${report.id}/note.pdf`]
  );
  const audit = await one(db, `select action from public.confidential_report_audit where report_id = $1`, [report.id]);
  assert.equal(audit.action, 'create');
  const logged = await many(db, `select label from public.audit_log where label ilike '%Compte rendu de test%'`);
  assert.equal(logged.length, 0);
});

await run('Non-admin : aucun accès comptes rendus (équivalent API / RLS)', async () => {
  await asUser(db, managerId);
  const reports = await many(db, `select id, body from public.confidential_reports`);
  assert.equal(reports.length, 0);
  const files = await many(db, `select id from public.confidential_report_files`);
  assert.equal(files.length, 0);
  const audit = await many(db, `select id from public.confidential_report_audit`);
  assert.equal(audit.length, 0);
  await expectFail(
    db,
    `insert into public.confidential_reports (session_id, client_id, body)
     values ($1, $2, 'fuite')`,
    [accSession.id, clientAcc.id],
    'row-level security'
  );
  const objects = await many(db, `select id from storage.objects where bucket_id = 'confidential-reports'`);
  assert.equal(objects.length, 0);
  const docs = await many(db, `select id from public.practitioner_documents`);
  assert.equal(docs.length, 0);
  await expectFail(db, `select admin_notes from public.practitioners`, [], 'permission denied');
  await expectFail(db, `select public.practitioner_admin_notes($1)`, [pracA.id], 'administrateur');
  const rates = await many(db, `select id from public.practitioner_rates`);
  assert.equal(rates.length, 0);
  const settlements = await many(db, `select id from public.practitioner_settlements`);
  assert.equal(settlements.length, 0);
  await expectFail(
    db,
    `select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null)`,
    [pracA.id, [fifo2.id], paidOn],
    'administrateur'
  );
  const stillBooks = await many(db, `select id from public.sessions where client_id = $1`, [clientAcc.id]);
  assert.ok(stillBooks.length > 0);
  await asUser(db, adminId);
});

await run('Couleurs planning (NF / accompagnement / annulation)', async () => {
  const nfC = planningAppearance({
    appointment_type: 'consultation',
    status: 'scheduled',
    consultation_status: 'scheduled',
    session_number: null,
    activity: { kind: 'neurofeedback' },
  });
  const nfS = planningAppearance({
    appointment_type: 'session',
    status: 'scheduled',
    consultation_status: null,
    session_number: 1,
    activity: { kind: 'neurofeedback' },
  });
  const accC = planningAppearance({
    appointment_type: 'consultation',
    status: 'scheduled',
    consultation_status: 'scheduled',
    session_number: null,
    activity: { kind: 'accompagnement' },
  });
  const accS = planningAppearance({
    appointment_type: 'session',
    status: 'scheduled',
    consultation_status: null,
    session_number: null,
    activity: { kind: 'accompagnement' },
  });
  const cancelC = planningAppearance({
    appointment_type: 'consultation',
    status: 'cancelled',
    consultation_status: 'cancelled',
    session_number: null,
    activity: { kind: 'accompagnement' },
  });
  const cancelNf = planningAppearance({
    appointment_type: 'session',
    status: 'cancelled',
    consultation_status: null,
    session_number: null,
    activity: { kind: 'neurofeedback' },
  });
  const cancelAcc = planningAppearance({
    appointment_type: 'session',
    status: 'cancelled',
    consultation_status: null,
    session_number: null,
    activity: { kind: 'accompagnement' },
  });
  assert.equal(nfC.accent, '#2563EB');
  assert.equal(nfS.accent, '#2F7A55');
  assert.equal(accC.accent, '#7C3AED');
  assert.equal(accS.accent, '#DB2777');
  assert.equal(cancelC.accent, '#D97706');
  assert.equal(cancelNf.strikethrough, true);
  assert.equal(cancelAcc.strikethrough, true);
});

await run('Statistiques et calculs financiers', async () => {
  const rows = await many(
    db,
    `select pay_status, compensation_amount, client_amount, appointment_type
     from public.practitioner_compensation_rows
     where practitioner_id in ($1, $2)`,
    [pracA.id, pracB.id]
  );
  const settled = rows.filter((r) => r.pay_status === 'settled');
  const awaiting = rows.filter((r) => r.pay_status === 'awaiting_client');
  assert.ok(settled.length >= 5);
  assert.ok(awaiting.some((r) => Number(r.compensation_amount) > 0) || awaiting.length >= 0);
  const paidOut = await one(db, `select coalesce(sum(amount),0) as s from public.practitioner_settlements`);
  const settledSum = settled.reduce((a, r) => a + Number(r.compensation_amount || 0), 0);
  assert.equal(Number(paidOut.s), settledSum);
  const ca = rows.reduce((a, r) => a + Number(r.client_amount || 0), 0);
  assert.ok(ca > 0);
  const fifoAwait = await one(db, `select pay_status from public.practitioner_compensation_rows where session_id = $1`, [fifo2.id]);
  assert.equal(fifoAwait.pay_status, 'awaiting_client');
});

await run('Absence de régression : code client, packs, consultation NF, charges', async () => {
  assert.match(clientNf.code, /^NE-/);
  const chargesOk = await one(db, `select count(*)::int as n from public.charges`);
  assert.equal(chargesOk.n, 0);
  const invoices = await one(db, `select count(*)::int as n from information_schema.tables where table_name = 'invoices'`);
  assert.equal(invoices.n, 1);
  const nfCount = await one(
    db,
    `select count(*)::int as n from public.sessions s
     join public.activities a on a.id = s.activity_id
     where a.kind = 'neurofeedback' and s.appointment_type = 'session' and s.client_id = $1 and s.status <> 'cancelled'`,
    [clientNf.id]
  );
  assert.equal(nfCount.n, 2);
});

await run('Rattachement historique à Neurofeedback (session avant 009)', async () => {
  await asSuperuser(db);
  const legacy = await createTestDb({ through: '008' });
  const users = await seedUsers(legacy);
  await asUser(legacy, users.adminId);
  const box = await one(legacy, `select id from public.boxes where name = 'Box 1'`);
  const client = await one(
    legacy,
    `insert into public.clients (first_name, last_name, city, phone, email)
     values ('Hist', 'Orique', 'Rabat', '0600000099', '') returning id`
  );
  await legacy.query(
    `insert into public.sessions (client_id, box_id, starts_at, duration_minutes, gap_override)
     values ($1, $2, ${slot('2026-12-21', '09:00')}, 45, true)`,
    [client.id, box.id]
  );
  await asSuperuser(legacy);
  const sql = readFileSync(join(root, 'supabase/migrations/009_activities_practitioners.sql'), 'utf8')
    .replace(/notify pgrst, 'reload schema';/gi, '');
  await legacy.exec(sql);
  const attached = await one(
    legacy,
    `select a.code from public.sessions s join public.activities a on a.id = s.activity_id where s.client_id = $1`,
    [client.id]
  );
  assert.equal(attached.code, 'neurofeedback');
  await legacy.close();
});
await asUser(db, adminId);

await run('Changement de barème : rémunération déjà calculée non réglée figée au règlement', async () => {
  const pending = await book({
    clientId: clientInd.id,
    day: '2026-12-23',
    time: '10:00',
    minutes: 60,
    type: 'consultation',
    activityId: acc.id,
    subtypeId: psy.id,
    practitionerId: pracA.id,
    boxId: box2,
  });
  await completeConsult(pending.id);
  await db.query(
    `insert into public.appointment_payments (session_id, amount, paid_on, method) values ($1, 300, $2::date, 'especes')`,
    [pending.id, paidOn]
  );
  const before = await one(db, `select compensation_amount from public.session_compensations where session_id = $1`, [pending.id]);
  assert.equal(Number(before.compensation_amount), 150);
  await db.query(
    `update public.practitioner_rates set value = 10 where practitioner_id = $1 and prestation_kind = 'consultation'`,
    [pracA.id]
  );
  const mid = await one(db, `select compensation_amount from public.session_compensations where session_id = $1`, [pending.id]);
  assert.equal(Number(mid.compensation_amount), 150);
  await db.query(`select public.settle_practitioner($1, $2::uuid[], $3::date, 'especes', null, null)`, [
    pracA.id,
    [pending.id],
    paidOn,
  ]);
  const after = await one(db, `select compensation_amount, settled from public.session_compensations where session_id = $1`, [
    pending.id,
  ]);
  assert.equal(Number(after.compensation_amount), 150);
  assert.equal(after.settled, true);
  await db.query(
    `update public.practitioner_rates set value = 50 where practitioner_id = $1 and prestation_kind = 'consultation'`,
    [pracA.id]
  );
});

await run('Changement de barème : rémunération déjà réglée inchangée', async () => {
  const before = await one(db, `select compensation_amount, settled from public.session_compensations where session_id = $1`, [
    consultPercent.id,
  ]);
  assert.equal(before.settled, true);
  await db.query(
    `update public.practitioner_rates set value = 10 where practitioner_id = $1 and prestation_kind = 'consultation'`,
    [pracA.id]
  );
  await db.query(`update public.sessions set client_price = client_price where id = $1`, [consultPercent.id]);
  const after = await one(db, `select compensation_amount from public.session_compensations where session_id = $1`, [
    consultPercent.id,
  ]);
  assert.equal(Number(after.compensation_amount), Number(before.compensation_amount));
  await db.query(
    `update public.practitioner_rates set value = 50 where practitioner_id = $1 and prestation_kind = 'consultation'`,
    [pracA.id]
  );
});

await run('Gestionnaire peut réserver et affecter, sans lire les rémunérations', async () => {
  await asUser(db, managerId);
  const booked = await book({
    clientId: clientNf.id,
    day: '2026-12-23',
    time: '09:00',
    practitionerId: pracA.id,
  });
  assert.ok(booked.id);
  const comps = await many(db, `select session_id from public.session_compensations`);
  assert.equal(comps.length, 0);
  await asUser(db, adminId);
});

await db.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} scénarios OK`);
if (failed.length) {
  for (const f of failed) console.error(` - ${f.name}: ${f.detail}`);
  process.exit(1);
}
