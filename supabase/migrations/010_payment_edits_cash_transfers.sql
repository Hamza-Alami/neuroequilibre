-- =============================================================================
-- NeuroÉquilibre — Migration 010
--   · Modification des règlements clients (tous les utilisateurs staff)
--   · Traçabilité : utilisateur, date/heure, anciennes et nouvelles valeurs
--   · Transferts internes de trésorerie (admin) entre caisse, banque et Fouad
--   · Soldes caisse / banque / fonds Fouad / trésorerie globale, sans effet sur le CA
--
-- Numérotée 010 : la 009 est réservée à la PR Activités et intervenants (non fusionnée).
-- Cette migration ne dépend que de 002 → 008 (production actuelle).
--
-- À exécuter une seule fois dans Supabase → SQL Editor, après la 008
-- (et après la 009 si celle-ci a déjà été appliquée).
-- Ne pas exécuter en production sans l'accord explicite de Fouad.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Règlements : référence facultative (le commentaire reste dans note)
-- -----------------------------------------------------------------------------

alter table public.pack_payments add column if not exists reference text;

-- -----------------------------------------------------------------------------
-- Contrôle des règlements : plafond inchangé ; un pack abandonné bloque
-- seulement un NOUVEAU règlement, pas la correction d'un règlement existant.
-- -----------------------------------------------------------------------------

create or replace function public.pack_payments_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_agreed numeric;
  v_waived numeric;
  v_paid numeric;
  v_today date;
  v_status text;
  v_cap numeric;
begin
  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  if new.paid_on > v_today then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'La date de règlement ne peut pas être dans le futur.';
  end if;

  select agreed_price, status into v_agreed, v_status
  from public.client_packs where id = new.client_pack_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR', message = 'Pack introuvable.';
  end if;
  if v_status = 'abandoned' and tg_op = 'INSERT' then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'Ce pack est abandonné : aucun règlement supplémentaire n''est possible.';
  end if;

  select coalesce(sum(amount), 0) into v_waived
  from public.pack_waivers where client_pack_id = new.client_pack_id;

  select coalesce(sum(amount), 0) into v_paid
  from public.pack_payments
  where client_pack_id = new.client_pack_id and id <> new.id;

  v_cap := v_agreed - v_waived;
  if v_paid + new.amount > v_cap then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = format(
        'Le total réglé (%s) dépasserait le montant encore dû (%s). Reste à payer : %s.',
        public.money_text(v_paid + new.amount),
        public.money_text(v_cap),
        public.money_text(greatest(v_cap - v_paid, 0))
      );
  end if;
  return new;
end;
$$;

-- Empêche de rattacher un règlement à un autre pack ou de réécrire le reçu.
create or replace function public.pack_payments_freeze()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.client_pack_id := old.client_pack_id;
    new.receipt_number := old.receipt_number;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists pack_payments_freeze_trg on public.pack_payments;
create trigger pack_payments_freeze_trg before update on public.pack_payments
  for each row execute function public.pack_payments_freeze();

-- -----------------------------------------------------------------------------
-- Historique dédié des modifications de règlements
-- -----------------------------------------------------------------------------

create table if not exists public.pack_payment_edits (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.pack_payments (id) on delete cascade,
  actor_id uuid,
  actor_name text,
  edited_at timestamptz not null default now(),
  old_values jsonb not null,
  new_values jsonb not null
);

create index if not exists pack_payment_edits_payment_idx
  on public.pack_payment_edits (payment_id, edited_at desc);

create or replace function public.pack_payment_edit_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op <> 'UPDATE' then
    return null;
  end if;
  v_old := jsonb_build_object(
    'paid_on', old.paid_on,
    'method', old.method,
    'amount', old.amount,
    'reference', old.reference,
    'note', old.note
  );
  v_new := jsonb_build_object(
    'paid_on', new.paid_on,
    'method', new.method,
    'amount', new.amount,
    'reference', new.reference,
    'note', new.note
  );
  if v_old = v_new then
    return null;
  end if;
  insert into public.pack_payment_edits (payment_id, actor_id, actor_name, old_values, new_values)
  values (
    new.id,
    v_actor,
    coalesce((select full_name from public.profiles where id = v_actor), 'Système'),
    v_old,
    v_new
  );
  return null;
end;
$$;

drop trigger if exists pack_payment_edit_audit_trg on public.pack_payments;
create trigger pack_payment_edit_audit_trg after update on public.pack_payments
  for each row execute function public.pack_payment_edit_audit();

-- Tous les utilisateurs staff peuvent corriger un règlement. Suppression : admin.
drop policy if exists payments_update on public.pack_payments;
create policy payments_update on public.pack_payments for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

alter table public.pack_payment_edits enable row level security;
drop policy if exists pack_payment_edits_select on public.pack_payment_edits;
create policy pack_payment_edits_select on public.pack_payment_edits for select to authenticated
  using (public.is_staff());
revoke insert, update, delete on public.pack_payment_edits from anon, authenticated;

create or replace function public.update_pack_payment(
  p_id uuid,
  p_paid_on date,
  p_method text,
  p_amount numeric,
  p_reference text,
  p_note text
)
returns public.pack_payments
language plpgsql security invoker set search_path = public as $$
declare
  v_row public.pack_payments;
begin
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Accès refusé.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'Le montant du règlement doit être positif.';
  end if;
  if p_method is null or p_method not in ('especes', 'carte', 'virement', 'cheque', 'autre') then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'Mode de règlement invalide.';
  end if;

  update public.pack_payments
  set paid_on = p_paid_on,
      method = p_method,
      amount = p_amount,
      reference = nullif(trim(p_reference), ''),
      note = nullif(trim(p_note), '')
  where id = p_id
  returning * into v_row;

  if not found then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'Règlement introuvable ou accès refusé.';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.update_pack_payment(uuid, date, text, numeric, text, text) from public, anon;
grant execute on function public.update_pack_payment(uuid, date, text, numeric, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Comptes de trésorerie (distincts des modes de règlement)
--   caisse  Caisse espèces
--   banque  Compte bancaire
--   fouad   Fonds détenus par Fouad (propriété du centre, dans la trésorerie)
-- Correspondance des encaissements :
--   espèces                         → caisse
--   carte, chèque, virement, autre  → banque
--   charges caisse                  → caisse
--   charges carte / application     → banque
--   fonds Fouad                     → uniquement par transfert
-- -----------------------------------------------------------------------------

create table if not exists public.cash_transfers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  transferred_on date not null,
  from_account text not null,
  to_account text not null,
  amount numeric(12, 2) not null check (amount > 0),
  reference text,
  comment text,
  document_path text,
  document_name text,
  status text not null default 'posted' check (status in ('posted', 'cancelled')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  cancelled_reason text,
  constraint cash_transfers_distinct_accounts check (from_account <> to_account)
);

alter table public.cash_transfers drop constraint if exists cash_transfers_from_account_check;
alter table public.cash_transfers drop constraint if exists cash_transfers_to_account_check;
alter table public.cash_transfers drop constraint if exists cash_transfers_from_account_allowed;
alter table public.cash_transfers drop constraint if exists cash_transfers_to_account_allowed;
alter table public.cash_transfers
  add constraint cash_transfers_from_account_allowed
  check (from_account in ('caisse', 'banque', 'fouad'));
alter table public.cash_transfers
  add constraint cash_transfers_to_account_allowed
  check (to_account in ('caisse', 'banque', 'fouad'));

create index if not exists cash_transfers_on_idx on public.cash_transfers (transferred_on desc, created_at desc);
create index if not exists cash_transfers_from_idx on public.cash_transfers (from_account, transferred_on);
create index if not exists cash_transfers_to_idx on public.cash_transfers (to_account, transferred_on);

drop trigger if exists cash_transfers_touch on public.cash_transfers;
create trigger cash_transfers_touch before update on public.cash_transfers
  for each row execute function public.touch_updated_at();

create table if not exists public.cash_transfer_events (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.cash_transfers (id) on delete restrict,
  action text not null check (action in ('create', 'update', 'cancel')),
  actor_id uuid,
  actor_name text,
  occurred_at timestamptz not null default now(),
  old_values jsonb,
  new_values jsonb
);

create index if not exists cash_transfer_events_transfer_idx
  on public.cash_transfer_events (transfer_id, occurred_at desc);

create or replace function public.treasury_account_for_payment(p_method text)
returns text language sql immutable as $$
  select case p_method
    when 'especes' then 'caisse'
    else 'banque'
  end;
$$;

create or replace function public.treasury_account_for_charge(p_method text)
returns text language sql immutable as $$
  select case p_method
    when 'caisse' then 'caisse'
    when 'carte_bancaire' then 'banque'
    when 'application_bancaire' then 'banque'
    else null
  end;
$$;

create or replace function public.treasury_balance(
  p_account text,
  p_as_of date default null,
  p_exclude_transfer uuid default null
)
returns numeric
language plpgsql stable security invoker set search_path = public as $$
declare
  v_as_of date;
  v_in numeric;
  v_out numeric;
  v_tin numeric;
  v_tout numeric;
begin
  if p_account not in ('caisse', 'banque', 'fouad') then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Compte de trésorerie inconnu.';
  end if;
  if p_as_of is null then
    select (now() at time zone timezone)::date into v_as_of from public.centre_settings where id = 1;
  else
    v_as_of := p_as_of;
  end if;

  select coalesce(sum(amount), 0) into v_in
  from public.pack_payments
  where public.treasury_account_for_payment(method) = p_account
    and paid_on <= v_as_of;

  select coalesce(sum(amount), 0) into v_out
  from public.charges
  where public.treasury_account_for_charge(payment_method) = p_account
    and spent_on <= v_as_of;

  select coalesce(sum(amount), 0) into v_tin
  from public.cash_transfers
  where status = 'posted' and to_account = p_account and transferred_on <= v_as_of
    and (p_exclude_transfer is null or id <> p_exclude_transfer);

  select coalesce(sum(amount), 0) into v_tout
  from public.cash_transfers
  where status = 'posted' and from_account = p_account and transferred_on <= v_as_of
    and (p_exclude_transfer is null or id <> p_exclude_transfer);

  return v_in - v_out + v_tin - v_tout;
end;
$$;

drop function if exists public.treasury_balances();

create function public.treasury_balances()
returns table (
  account text,
  balance numeric,
  cash_balance numeric,
  bank_balance numeric,
  fouad_balance numeric,
  total_balance numeric
)
language sql stable security invoker set search_path = public as $$
  with b as (
    select
      public.treasury_balance('caisse') as cash_balance,
      public.treasury_balance('banque') as bank_balance,
      public.treasury_balance('fouad') as fouad_balance
  )
  select x.account, x.balance, b.cash_balance, b.bank_balance, b.fouad_balance,
         (b.cash_balance + b.bank_balance + b.fouad_balance) as total_balance
  from b
  cross join lateral (
    values
      ('caisse', b.cash_balance),
      ('banque', b.bank_balance),
      ('fouad', b.fouad_balance)
  ) as x(account, balance);
$$;

create or replace view public.treasury_movements with (security_invoker = true) as
select
  ('payment:' || p.id::text) as id,
  p.paid_on as moved_on,
  public.treasury_account_for_payment(p.method) as account,
  'payment'::text as kind,
  p.amount as amount_in,
  0::numeric as amount_out,
  p.receipt_number as reference,
  p.note as comment,
  p.id as source_id,
  null::text as status
from public.pack_payments p
union all
select
  ('charge:' || c.id::text),
  c.spent_on,
  public.treasury_account_for_charge(c.payment_method),
  'charge',
  0::numeric,
  c.amount,
  c.reference,
  c.label,
  c.id,
  null::text
from public.charges c
union all
select
  ('transfer-out:' || t.id::text),
  t.transferred_on,
  t.from_account,
  'transfer',
  0::numeric,
  t.amount,
  t.reference,
  t.comment,
  t.id,
  t.status
from public.cash_transfers t
union all
select
  ('transfer-in:' || t.id::text),
  t.transferred_on,
  t.to_account,
  'transfer',
  t.amount,
  0::numeric,
  t.reference,
  t.comment,
  t.id,
  t.status
from public.cash_transfers t;

revoke all on public.treasury_movements from anon;
grant select on public.treasury_movements to authenticated;

create or replace function public.cash_transfer_snapshot(t public.cash_transfers)
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'transferred_on', t.transferred_on,
    'from_account', t.from_account,
    'to_account', t.to_account,
    'amount', t.amount,
    'reference', t.reference,
    'comment', t.comment,
    'document_path', t.document_path,
    'document_name', t.document_name,
    'status', t.status
  );
$$;

create or replace function public.cash_transfer_log(
  p_transfer_id uuid,
  p_action text,
  p_old jsonb,
  p_new jsonb
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
begin
  insert into public.cash_transfer_events (transfer_id, action, actor_id, actor_name, old_values, new_values)
  values (
    p_transfer_id,
    p_action,
    v_actor,
    coalesce((select full_name from public.profiles where id = v_actor), 'Système'),
    p_old,
    p_new
  );
end;
$$;

create or replace function public.create_cash_transfer(
  p_transferred_on date,
  p_from_account text,
  p_to_account text,
  p_amount numeric,
  p_reference text,
  p_comment text,
  p_document_path text,
  p_document_name text,
  p_request_id uuid
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_today date;
  v_balance numeric;
  v_id uuid;
  v_existing uuid;
  v_row public.cash_transfers;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Seul l''administrateur peut créer un transfert.';
  end if;
  if p_request_id is null then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Identifiant de requête manquant.';
  end if;

  select id into v_existing from public.cash_transfers where request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  perform pg_advisory_xact_lock(hashtext('public.cash_transfers'));

  select id into v_existing from public.cash_transfers where request_id = p_request_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  if p_transferred_on is null or p_transferred_on > v_today then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'La date du transfert ne peut pas être dans le futur.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Le montant du transfert doit être positif.';
  end if;
  if p_from_account is null or p_to_account is null
     or p_from_account not in ('caisse', 'banque', 'fouad')
     or p_to_account not in ('caisse', 'banque', 'fouad') then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Compte de trésorerie invalide.';
  end if;
  if p_from_account = p_to_account then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Le compte source et le compte destinataire doivent être différents.';
  end if;

  v_balance := public.treasury_balance(p_from_account, p_transferred_on);
  if v_balance < p_amount then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = format('Solde insuffisant sur le compte source (%s).', public.money_text(v_balance));
  end if;

  insert into public.cash_transfers (
    request_id, transferred_on, from_account, to_account, amount,
    reference, comment, document_path, document_name
  ) values (
    p_request_id, p_transferred_on, p_from_account, p_to_account, p_amount,
    nullif(trim(p_reference), ''), nullif(trim(p_comment), ''),
    nullif(trim(p_document_path), ''), nullif(trim(p_document_name), '')
  )
  returning * into v_row;

  perform public.cash_transfer_log(v_row.id, 'create', null, public.cash_transfer_snapshot(v_row));
  return v_row.id;
end;
$$;

create or replace function public.update_cash_transfer(
  p_id uuid,
  p_transferred_on date,
  p_from_account text,
  p_to_account text,
  p_amount numeric,
  p_reference text,
  p_comment text,
  p_document_path text,
  p_document_name text
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_today date;
  v_old public.cash_transfers;
  v_row public.cash_transfers;
  v_balance numeric;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Seul l''administrateur peut modifier un transfert.';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.cash_transfers'));

  select * into v_old from public.cash_transfers where id = p_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR', message = 'Transfert introuvable.';
  end if;
  if v_old.status <> 'posted' then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Un transfert annulé ne peut plus être modifié.';
  end if;

  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  if p_transferred_on is null or p_transferred_on > v_today then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'La date du transfert ne peut pas être dans le futur.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Le montant du transfert doit être positif.';
  end if;
  if p_from_account is null or p_to_account is null
     or p_from_account not in ('caisse', 'banque', 'fouad')
     or p_to_account not in ('caisse', 'banque', 'fouad') then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Compte de trésorerie invalide.';
  end if;
  if p_from_account = p_to_account then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Le compte source et le compte destinataire doivent être différents.';
  end if;

  v_balance := public.treasury_balance(p_from_account, p_transferred_on, p_id);
  if v_balance < p_amount then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = format('Solde insuffisant sur le compte source (%s).', public.money_text(v_balance));
  end if;

  update public.cash_transfers
  set transferred_on = p_transferred_on,
      from_account = p_from_account,
      to_account = p_to_account,
      amount = p_amount,
      reference = nullif(trim(p_reference), ''),
      comment = nullif(trim(p_comment), ''),
      document_path = coalesce(nullif(trim(p_document_path), ''), document_path),
      document_name = coalesce(nullif(trim(p_document_name), ''), document_name),
      status = 'posted'
  where id = p_id
  returning * into v_row;

  perform public.cash_transfer_log(
    v_row.id, 'update', public.cash_transfer_snapshot(v_old), public.cash_transfer_snapshot(v_row)
  );
  return v_row.id;
end;
$$;

create or replace function public.cancel_cash_transfer(p_id uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_old public.cash_transfers;
  v_row public.cash_transfers;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Seul l''administrateur peut annuler un transfert.';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR',
      message = 'Indiquez le motif d''annulation.';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.cash_transfers'));

  select * into v_old from public.cash_transfers where id = p_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'TREASURY_ERROR', message = 'Transfert introuvable.';
  end if;
  if v_old.status = 'cancelled' then
    return v_old.id;
  end if;

  update public.cash_transfers
  set status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = auth.uid(),
      cancelled_reason = trim(p_reason)
  where id = p_id
  returning * into v_row;

  perform public.cash_transfer_log(
    v_row.id, 'cancel', public.cash_transfer_snapshot(v_old), public.cash_transfer_snapshot(v_row)
  );
  return v_row.id;
end;
$$;

revoke execute on function public.treasury_balance(text, date, uuid) from public, anon;
revoke execute on function public.treasury_balances() from public, anon;
revoke execute on function public.create_cash_transfer(date, text, text, numeric, text, text, text, text, uuid) from public, anon;
revoke execute on function public.update_cash_transfer(uuid, date, text, text, numeric, text, text, text, text) from public, anon;
revoke execute on function public.cancel_cash_transfer(uuid, text) from public, anon;
grant execute on function public.treasury_balance(text, date, uuid) to authenticated;
grant execute on function public.treasury_balances() to authenticated;
grant execute on function public.treasury_account_for_payment(text) to authenticated;
grant execute on function public.treasury_account_for_charge(text) to authenticated;
grant execute on function public.create_cash_transfer(date, text, text, numeric, text, text, text, text, uuid) to authenticated;
grant execute on function public.update_cash_transfer(uuid, date, text, text, numeric, text, text, text, text) to authenticated;
grant execute on function public.cancel_cash_transfer(uuid, text) to authenticated;

alter table public.cash_transfers enable row level security;
alter table public.cash_transfer_events enable row level security;

drop policy if exists cash_transfers_select on public.cash_transfers;
create policy cash_transfers_select on public.cash_transfers for select to authenticated
  using (public.is_staff());

drop policy if exists cash_transfer_events_select on public.cash_transfer_events;
create policy cash_transfer_events_select on public.cash_transfer_events for select to authenticated
  using (public.is_staff());

-- Écritures uniquement via RPC security definer (contrôle is_admin).
revoke insert, update, delete on public.cash_transfers from anon, authenticated;
revoke insert, update, delete on public.cash_transfer_events from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Journal : anciennes / nouvelles valeurs + libellés transferts
-- -----------------------------------------------------------------------------

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_old jsonb;
  v_action text;
  v_label text;
  v_details jsonb;
  v_actor uuid := auth.uid();
  v_tz text;
begin
  if pg_trigger_depth() > 1 or coalesce(current_setting('app.skip_session_checks', true), '') = 'on' then
    return null;
  end if;

  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_old := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_action := case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end;

  if tg_table_name = 'sessions' and tg_op = 'UPDATE' then
    if v_old ->> 'appointment_type' = 'consultation'
       and v_row ->> 'appointment_type' = 'session'
       and v_row ->> 'consultation_status' = 'converted' then
      v_action := 'convert';
    elsif v_row ->> 'appointment_type' = 'consultation'
       and coalesce(v_row ->> 'consultation_status', '') <> coalesce(v_old ->> 'consultation_status', '') then
      v_action := case v_row ->> 'consultation_status'
        when 'cancelled' then 'cancel'
        when 'no_show' then 'no_show'
        when 'completed_not_converted' then 'complete'
        else 'restore'
      end;
    elsif v_row ->> 'status' <> v_old ->> 'status' then
      v_action := case v_row ->> 'status'
        when 'cancelled' then 'cancel' when 'completed' then 'complete' else 'restore' end;
    end if;
  end if;
  if tg_table_name = 'invoices' and tg_op = 'UPDATE' and v_row ->> 'status' = 'cancelled'
     and v_old ->> 'status' <> 'cancelled' then
    v_action := 'cancel';
  end if;
  if tg_table_name = 'client_packs' and tg_op = 'UPDATE'
     and v_row ->> 'status' = 'abandoned' and coalesce(v_old ->> 'status', '') <> 'abandoned' then
    v_action := 'abandon';
  end if;
  if tg_table_name = 'pack_session_transfers' and tg_op = 'INSERT' then
    v_action := 'transfer';
  end if;
  if tg_table_name = 'pack_waivers' and tg_op = 'INSERT' then
    v_action := 'waive';
  end if;
  if tg_table_name = 'cash_transfers' and tg_op = 'INSERT' then
    v_action := 'transfer';
  end if;
  if tg_table_name = 'cash_transfers' and tg_op = 'UPDATE'
     and v_row ->> 'status' = 'cancelled' and coalesce(v_old ->> 'status', '') <> 'cancelled' then
    v_action := 'cancel';
  end if;

  if tg_op = 'UPDATE' then
    v_details := jsonb_build_object('old', v_old, 'new', v_row);
  elsif tg_op = 'INSERT' then
    v_details := jsonb_build_object('new', v_row);
  else
    v_details := jsonb_build_object('old', v_row);
  end if;

  select timezone into v_tz from public.centre_settings where id = 1;

  v_label := case tg_table_name
    when 'clients' then concat_ws(' ', v_row ->> 'code', '·', v_row ->> 'first_name', v_row ->> 'last_name')
    when 'sessions' then (
      select concat_ws(' · ',
        case
          when v_action = 'convert' then 'Consultation → Séance'
          when v_row ->> 'appointment_type' = 'consultation' then 'Consultation'
          else null
        end,
        c.first_name || ' ' || c.last_name, b.name,
        to_char((v_row ->> 'starts_at')::timestamptz at time zone v_tz, 'DD/MM/YYYY HH24:MI'))
      from (select 1) x
      left join public.clients c on c.id = (v_row ->> 'client_id')::uuid
      left join public.boxes b on b.id = (v_row ->> 'box_id')::uuid)
    when 'boxes' then v_row ->> 'name'
    when 'box_blocks' then concat_ws(' · ',
      coalesce((select name from public.boxes where id = (v_row ->> 'box_id')::uuid), 'Tout le centre'),
      to_char((v_row ->> 'starts_at')::timestamptz at time zone v_tz, 'DD/MM/YYYY HH24:MI') || ' → ' ||
      to_char((v_row ->> 'ends_at')::timestamptz at time zone v_tz, 'HH24:MI'),
      nullif(v_row ->> 'reason', ''))
    when 'questionnaire_themes' then v_row ->> 'title'
    when 'questionnaire_difficulties' then v_row ->> 'label'
    when 'kyc_sections' then v_row ->> 'title'
    when 'kyc_fields' then v_row ->> 'label'
    when 'centre_settings' then 'Paramètres du centre'
    when 'assessments' then (
      select c.first_name || ' ' || c.last_name from public.clients c
      where c.id = (v_row ->> 'client_id')::uuid)
    when 'acquisition_sources' then v_row ->> 'label'
    when 'packs' then v_row ->> 'name'
    when 'message_templates' then v_row ->> 'title'
    when 'client_packs' then concat_ws(' · ',
      (select c.first_name || ' ' || c.last_name from public.clients c where c.id = (v_row ->> 'client_id')::uuid),
      v_row ->> 'pack_name',
      public.money_text((v_row ->> 'agreed_price')::numeric),
      case when v_action = 'abandon' then 'Abandon · ' || coalesce(v_row ->> 'abandoned_reason', '') end)
    when 'pack_payments' then concat_ws(' · ',
      v_row ->> 'receipt_number',
      (select c.first_name || ' ' || c.last_name || ' — ' || cp.pack_name
       from public.client_packs cp join public.clients c on c.id = cp.client_id
       where cp.id = (v_row ->> 'client_pack_id')::uuid),
      public.money_text((v_row ->> 'amount')::numeric),
      to_char((v_row ->> 'paid_on')::date, 'DD/MM/YYYY'))
    when 'pack_waivers' then concat_ws(' · ',
      (select c.first_name || ' ' || c.last_name || ' — ' || cp.pack_name
       from public.client_packs cp join public.clients c on c.id = cp.client_id
       where cp.id = (v_row ->> 'client_pack_id')::uuid),
      'Renonciation ' || public.money_text((v_row ->> 'amount')::numeric),
      to_char((v_row ->> 'waived_on')::date, 'DD/MM/YYYY'),
      v_row ->> 'reason')
    when 'pack_session_transfers' then concat_ws(' · ',
      (v_row ->> 'session_count') || ' séance(s)',
      (select c.first_name || ' ' || c.last_name from public.clients c where c.id = (v_row ->> 'from_client_id')::uuid)
        || ' → ' ||
      (select c.first_name || ' ' || c.last_name from public.clients c where c.id = (v_row ->> 'to_client_id')::uuid),
      to_char((v_row ->> 'transferred_on')::date, 'DD/MM/YYYY'))
    when 'cash_transfers' then concat_ws(' · ',
      public.money_text((v_row ->> 'amount')::numeric),
      (case v_row ->> 'from_account'
        when 'caisse' then 'Caisse espèces'
        when 'banque' then 'Compte bancaire'
        when 'fouad' then 'Fonds détenus par Fouad'
        else v_row ->> 'from_account'
      end) || ' → ' || (case v_row ->> 'to_account'
        when 'caisse' then 'Caisse espèces'
        when 'banque' then 'Compte bancaire'
        when 'fouad' then 'Fonds détenus par Fouad'
        else v_row ->> 'to_account'
      end),
      to_char((v_row ->> 'transferred_on')::date, 'DD/MM/YYYY'),
      case when v_row ->> 'status' = 'cancelled' then 'Annulé' end)
    when 'client_status_changes' then concat_ws(' · ',
      (select c.first_name || ' ' || c.last_name from public.clients c where c.id = (v_row ->> 'client_id')::uuid),
      case v_row ->> 'mode' when 'active' then 'Actif' when 'inactive' then 'Inactif' else 'Automatique' end,
      'à partir du ' || to_char((v_row ->> 'effective_date')::date, 'DD/MM/YYYY'))
    when 'invoices' then concat_ws(' · ',
      v_row ->> 'number',
      v_row ->> 'billed_name',
      public.money_text((v_row ->> 'total_ttc')::numeric),
      case when tg_op = 'UPDATE' and v_action = 'cancel' then 'Motif : ' || (v_row ->> 'cancelled_reason') end)
    when 'charges' then concat_ws(' · ',
      v_row ->> 'label',
      public.money_text((v_row ->> 'amount')::numeric),
      case v_row ->> 'payment_method'
        when 'caisse' then 'Caisse'
        when 'carte_bancaire' then 'Carte bancaire'
        when 'application_bancaire' then 'Application bancaire'
        else v_row ->> 'payment_method'
      end,
      to_char((v_row ->> 'spent_on')::date, 'DD/MM/YYYY'))
    else null end;

  insert into public.audit_log (actor_id, actor_name, action, entity, entity_id, label, details)
  values (
    v_actor,
    coalesce((select full_name from public.profiles where id = v_actor), 'Système'),
    v_action, tg_table_name, v_row ->> 'id', v_label, v_details
  );
  return null;
end;
$$;

drop trigger if exists audit_cash_transfers on public.cash_transfers;
create trigger audit_cash_transfers after insert or update or delete on public.cash_transfers
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- Pièce justificative facultative (bucket privé)
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public)
    values ('cash-transfer-docs', 'cash-transfer-docs', false)
    on conflict (id) do nothing;
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'objects'
  ) then
    execute 'drop policy if exists cash_transfer_docs_select on storage.objects';
    execute $p$
      create policy cash_transfer_docs_select on storage.objects
        for select to authenticated
        using (bucket_id = 'cash-transfer-docs' and public.is_staff())
    $p$;
    execute 'drop policy if exists cash_transfer_docs_insert on storage.objects';
    execute $p$
      create policy cash_transfer_docs_insert on storage.objects
        for insert to authenticated
        with check (bucket_id = 'cash-transfer-docs' and public.is_admin())
    $p$;
    execute 'drop policy if exists cash_transfer_docs_update on storage.objects';
    execute $p$
      create policy cash_transfer_docs_update on storage.objects
        for update to authenticated
        using (bucket_id = 'cash-transfer-docs' and public.is_admin())
        with check (bucket_id = 'cash-transfer-docs' and public.is_admin())
    $p$;
    execute 'drop policy if exists cash_transfer_docs_delete on storage.objects';
    execute $p$
      create policy cash_transfer_docs_delete on storage.objects
        for delete to authenticated
        using (bucket_id = 'cash-transfer-docs' and public.is_admin())
    $p$;
  end if;
end;
$$;

notify pgrst, 'reload schema';
