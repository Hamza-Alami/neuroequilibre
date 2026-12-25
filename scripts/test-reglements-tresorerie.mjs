/**
 * Tests SQL jetables — règlements et trésorerie.
 * Usage : node scripts/test-reglements-tresorerie.mjs
 * N'utilise pas .env.local et ne contacte pas Supabase.
 */
import assert from 'node:assert/strict';
import { asUser, createTestDb } from './pglite-bootstrap.mjs';

const ADMIN = '11111111-1111-1111-1111-111111111111';
const MANAGER = '22222222-2222-2222-2222-222222222222';

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`OK  ${name}`);
  } catch (e) {
    console.error(`FAIL  ${name}`);
    throw e;
  }
}

async function seed(db) {
  await db.exec(`
    insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
      ('${ADMIN}', 'admin@test.local', '{"role":"admin"}', '{"full_name":"Admin Test"}'),
      ('${MANAGER}', 'manager@test.local', '{"role":"manager"}', '{"full_name":"Manager Test"}');
    insert into public.packs (name, reference_price, session_count, sort_order)
    values ('Pack 12', 5500, 12, 1);
  `);
}

async function setupPack(db) {
  const box = (await db.query(`select id from public.boxes order by sort_order limit 1`)).rows[0].id;
  const client = (
    await db.query(
      `insert into public.clients (first_name, last_name, city, country, phone, email)
       values ('Sara', 'Client', 'Casablanca', 'Maroc', '0600000000', 'sara@test.local') returning id`
    )
  ).rows[0].id;
  const pack = (await db.query(`select id, reference_price, session_count from public.packs order by sort_order limit 1`)).rows[0];
  const sold = (
    await db.query(
      `select public.sell_pack($1::uuid, $2::uuid, 0, 5500, current_date, null, 0, current_date, 'especes') as id`,
      [client, pack.id]
    )
  ).rows[0].id;
  return { client, packId: sold, box, catalog: pack };
}

const db = await createTestDb();
await seed(db);

await check('manager peut modifier un règlement', async () => {
  const { packId } = await asUser(db, ADMIN, () => setupPack(db));
  const pay = await asUser(db, MANAGER, async () => {
    const row = (
      await db.query(
        `insert into public.pack_payments (client_pack_id, amount, paid_on, method, note)
         values ($1, 5500, current_date, 'especes', 'initial') returning *`,
        [packId]
      )
    ).rows[0];
    const updated = (
      await db.query(`select * from public.update_pack_payment($1, current_date, 'carte', 5000, 'CHQ-1', 'corrigé')`, [
        row.id,
      ])
    ).rows[0];
    return { row, updated };
  });
  const updated = pay.updated.update_pack_payment ?? pay.updated;
  assert.equal(Number(updated.amount), 5000);
  assert.equal(updated.method, 'carte');
  assert.equal(updated.receipt_number, pay.row.receipt_number);
  assert.equal(updated.client_pack_id, packId);
});

await check('modification : pas de doublon, pack et séances inchangés, reste recalculé', async () => {
  const count = (await db.query(`select count(*)::int as n from public.pack_payments`)).rows[0].n;
  assert.equal(count, 1);
  const summary = (await db.query(`select remaining_amount, paid_amount, session_count, offered_sessions from public.client_pack_summary`))
    .rows[0];
  assert.equal(Number(summary.paid_amount), 5000);
  assert.equal(Number(summary.remaining_amount), 500);
  const sessions = (await db.query(`select session_count, offered_sessions from public.client_packs`)).rows[0];
  assert.equal(sessions.session_count, summary.session_count);
});

await check('audit modification : utilisateur, anciennes et nouvelles valeurs', async () => {
  const edit = (await db.query(`select * from public.pack_payment_edits order by edited_at desc limit 1`)).rows[0];
  assert.equal(edit.actor_name, 'Manager Test');
  assert.equal(Number(edit.old_values.amount), 5500);
  assert.equal(edit.old_values.method, 'especes');
  assert.equal(Number(edit.new_values.amount), 5000);
  assert.equal(edit.new_values.method, 'carte');
  const log = (
    await db.query(`select actor_name, details from public.audit_log where entity = 'pack_payments' and action = 'update' order by id desc limit 1`)
  ).rows[0];
  assert.equal(log.actor_name, 'Manager Test');
  assert.ok(log.details?.old);
  assert.ok(log.details?.new);
});

await check('plafond : le total réglé ne peut pas dépasser le montant dû', async () => {
  const id = (await db.query(`select id from public.pack_payments limit 1`)).rows[0].id;
  let blocked = false;
  try {
    await asUser(db, MANAGER, () =>
      db.query(`select public.update_pack_payment($1, current_date, 'carte', 6000, null, null)`, [id])
    );
  } catch {
    blocked = true;
  }
  assert.equal(blocked, true);
});

await check('exemple 5500 : caisse puis dépôt banque, CA et trésorerie globale inchangés', async () => {
  await db.exec(`delete from public.pack_payment_edits; delete from public.pack_payments; delete from public.client_packs; delete from public.clients;`);
  const { packId } = await asUser(db, ADMIN, () => setupPack(db));
  await asUser(db, ADMIN, () =>
    db.query(
      `insert into public.pack_payments (client_pack_id, amount, paid_on, method) values ($1, 5500, current_date, 'especes')`,
      [packId]
    )
  );
  const before = (await db.query(`select * from public.treasury_balances()`)).rows;
  const cashBefore = Number(before.find((r) => r.account === 'caisse').balance);
  const totalBefore = Number(before[0].total_balance);
  const caBefore = Number((await db.query(`select coalesce(sum(amount),0) as ca from public.pack_payments`)).rows[0].ca);
  assert.equal(cashBefore, 5500);

  const req = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  await asUser(db, ADMIN, () =>
    db.query(
      `select public.create_cash_transfer(current_date, 'caisse', 'banque', 5500, 'VERS-1', 'Dépôt', null, null, $1::uuid)`,
      [req]
    )
  );
  const after = (await db.query(`select * from public.treasury_balances()`)).rows;
  assert.equal(Number(after.find((r) => r.account === 'caisse').balance), 0);
  assert.equal(Number(after.find((r) => r.account === 'banque').balance), 5500);
  assert.equal(Number(after[0].total_balance), totalBefore);
  assert.equal(Number(after[0].bank_balance), 5500);
  assert.equal(Number(after[0].fouad_balance), 0);
  const caAfter = Number((await db.query(`select coalesce(sum(amount),0) as ca from public.pack_payments`)).rows[0].ca);
  assert.equal(caAfter, caBefore);
  const charges = Number((await db.query(`select coalesce(sum(amount),0) as n from public.charges`)).rows[0].n);
  assert.equal(charges, 0);
});

await check('double envoi du même request_id : un seul transfert', async () => {
  const req = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  await asUser(db, ADMIN, () =>
    db.query(
      `select public.create_cash_transfer(current_date, 'caisse', 'banque', 5500, 'VERS-1', 'Dépôt', null, null, $1::uuid)`,
      [req]
    )
  );
  const n = (await db.query(`select count(*)::int as n from public.cash_transfers`)).rows[0].n;
  assert.equal(n, 1);
});

await check('manager ne peut pas créer, modifier ni annuler un transfert', async () => {
  const id = (await db.query(`select id from public.cash_transfers limit 1`)).rows[0].id;
  for (const sql of [
    `select public.create_cash_transfer(current_date, 'banque', 'caisse', 10, null, null, null, null, gen_random_uuid())`,
    `select public.update_cash_transfer('${id}', current_date, 'caisse', 'banque', 100, null, null, null, null)`,
    `select public.cancel_cash_transfer('${id}', 'erreur')`,
  ]) {
    let blocked = false;
    try {
      await asUser(db, MANAGER, () => db.query(sql));
    } catch {
      blocked = true;
    }
    assert.equal(blocked, true, sql);
  }
  const visible = await asUser(db, MANAGER, async () => (await db.query(`select count(*)::int as n from public.cash_transfers`)).rows[0].n);
  assert.equal(visible, 1);
});

await check('montant positif, comptes distincts, solde source suffisant', async () => {
  const cases = [
    `select public.create_cash_transfer(current_date, 'caisse', 'banque', 0, null, null, null, null, gen_random_uuid())`,
    `select public.create_cash_transfer(current_date, 'banque', 'banque', 10, null, null, null, null, gen_random_uuid())`,
    `select public.create_cash_transfer(current_date, 'caisse', 'banque', 10, null, null, null, null, gen_random_uuid())`,
    `select public.create_cash_transfer(current_date, 'caisse', 'carte', 10, null, null, null, null, gen_random_uuid())`,
  ];
  for (const sql of cases) {
    let blocked = false;
    try {
      await asUser(db, ADMIN, () => db.query(sql));
    } catch {
      blocked = true;
    }
    assert.equal(blocked, true, sql);
  }
});

await check('modification et annulation conservent l historique', async () => {
  const id = (await db.query(`select id from public.cash_transfers limit 1`)).rows[0].id;
  await asUser(db, ADMIN, () =>
    db.query(`select public.update_cash_transfer($1, current_date, 'caisse', 'fouad', 2000, 'VERS-2', 'Ajusté', null, null)`, [
      id,
    ])
  );
  const moved = (await db.query(`select * from public.cash_transfers where id = $1`, [id])).rows[0];
  assert.equal(moved.to_account, 'fouad');
  assert.equal(Number(moved.amount), 2000);
  await asUser(db, ADMIN, () => db.query(`select public.cancel_cash_transfer($1, 'erreur de saisie')`, [id]));
  const cancelled = (await db.query(`select status, cancelled_reason from public.cash_transfers where id = $1`, [id])).rows[0];
  assert.equal(cancelled.status, 'cancelled');
  const events = (await db.query(`select action from public.cash_transfer_events where transfer_id = $1 order by occurred_at`, [id]))
    .rows.map((r) => r.action);
  assert.deepEqual(events, ['create', 'update', 'cancel']);
  const cash = Number((await db.query(`select public.treasury_balance('caisse') as b`)).rows[0].b);
  assert.equal(cash, 5500);
});

await check('transferts caisse → Fouad et banque → Fouad, pièce facultative', async () => {
  await asUser(db, ADMIN, () =>
    db.query(
      `select public.create_cash_transfer(current_date, 'caisse', 'banque', 1000, null, null, 'doc/bordereau.pdf', 'bordereau.pdf', gen_random_uuid())`
    )
  );
  await asUser(db, ADMIN, () =>
    db.query(
      `select public.create_cash_transfer(current_date, 'banque', 'fouad', 400, null, null, null, null, gen_random_uuid())`
    )
  );
  const rows = (await db.query(`select * from public.treasury_balances()`)).rows;
  assert.equal(Number(rows.find((r) => r.account === 'caisse').balance), 4500);
  assert.equal(Number(rows.find((r) => r.account === 'banque').balance), 600);
  assert.equal(Number(rows.find((r) => r.account === 'fouad').balance), 400);
  assert.equal(Number(rows[0].total_balance), 5500);
  const doc = (await db.query(`select document_name from public.cash_transfers where document_name is not null`)).rows[0];
  assert.equal(doc.document_name, 'bordereau.pdf');
});

await check('correspondance : espèces → caisse ; carte, chèque, virement, autre → banque', async () => {
  await db.exec(`
    delete from public.cash_transfer_events;
    delete from public.cash_transfers;
    delete from public.pack_payment_edits;
    delete from public.pack_payments;
    delete from public.client_packs;
    delete from public.clients;
    delete from public.charges;
  `);
  const { packId } = await asUser(db, ADMIN, () => setupPack(db));
  await asUser(db, ADMIN, () =>
    db.query(
      `insert into public.pack_payments (client_pack_id, amount, paid_on, method) values
        ($1, 1000, current_date, 'especes'),
        ($1, 800, current_date, 'carte'),
        ($1, 700, current_date, 'cheque'),
        ($1, 600, current_date, 'virement'),
        ($1, 500, current_date, 'autre')`,
      [packId]
    )
  );
  await db.exec(`
    insert into public.charges (spent_on, label, amount, payment_method)
    values
      (current_date, 'Charge caisse', 50, 'caisse'),
      (current_date, 'Charge carte', 30, 'carte_bancaire'),
      (current_date, 'Charge appli', 20, 'application_bancaire');
  `);
  const rows = (await db.query(`select * from public.treasury_balances()`)).rows;
  assert.equal(Number(rows.find((r) => r.account === 'caisse').balance), 950);
  assert.equal(Number(rows.find((r) => r.account === 'banque').balance), 2550);
  assert.equal(Number(rows.find((r) => r.account === 'fouad').balance), 0);
  assert.equal(Number(rows[0].total_balance), 3500);
});

await check('CA / charges / resultat : les transferts n entrent pas dans pack_payments ni charges', async () => {
  const payments = (await db.query(`select count(*)::int as n from public.pack_payments`)).rows[0].n;
  const charges = (await db.query(`select count(*)::int as n from public.charges`)).rows[0].n;
  assert.equal(payments, 5);
  assert.equal(charges, 3);
  const ca = Number((await db.query(`select coalesce(sum(amount),0) as ca from public.pack_payments`)).rows[0].ca);
  assert.equal(ca, 3600);
});

console.log(`\n${passed} tests OK`);
await db.close();
