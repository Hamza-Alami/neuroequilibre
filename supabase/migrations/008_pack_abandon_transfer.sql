-- =============================================================================
-- 008 — Abandon de pack (renonciation) + transfert de séances
-- Additive. Ne pas exécuter en production sans accord explicite.
-- Décisions produit : A1 (facture déjà émise inchangée) · B2 (abandon=admin, transfert=staff)
-- Facture émise APRÈS renonciation : montant = agreed_price − waived (snapshot net).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Colonnes packs vendus
-- -----------------------------------------------------------------------------

alter table public.client_packs
  add column if not exists transferred_out_sessions integer not null default 0
    check (transferred_out_sessions >= 0),
  add column if not exists forfeited_sessions integer not null default 0
    check (forfeited_sessions >= 0),
  add column if not exists status text not null default 'active'
    check (status in ('active', 'abandoned')),
  add column if not exists abandoned_at timestamptz,
  add column if not exists abandoned_by uuid references auth.users (id) on delete set null,
  add column if not exists abandoned_reason text,
  add column if not exists origin_client_pack_id uuid references public.client_packs (id) on delete set null,
  add column if not exists origin_transfer_id uuid;

comment on column public.client_packs.transferred_out_sessions is
  'Séances cédées à un autre client ; réduit le crédit utilisable sans toucher aux encaissements.';
comment on column public.client_packs.forfeited_sessions is
  'Séances restantes gelées lors d''un abandon ; réduit le crédit utilisable.';
comment on column public.client_packs.status is
  'active = pack ouvert ; abandoned = interrompu définitivement (historique conservé).';

-- -----------------------------------------------------------------------------
-- Renonciations (séparées des encaissements pack_payments)
-- -----------------------------------------------------------------------------

create table if not exists public.pack_waivers (
  id uuid primary key default gen_random_uuid(),
  client_pack_id uuid not null references public.client_packs (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  reason text not null,
  waived_on date not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists pack_waivers_pack_idx on public.pack_waivers (client_pack_id);
create index if not exists pack_waivers_waived_idx on public.pack_waivers (waived_on);

comment on table public.pack_waivers is
  'Montants renoncés (write-off). Ne comptent PAS dans le CA encaissé (pack_payments).';

-- -----------------------------------------------------------------------------
-- Transferts de séances
-- -----------------------------------------------------------------------------

create table if not exists public.pack_session_transfers (
  id uuid primary key default gen_random_uuid(),
  from_client_pack_id uuid not null references public.client_packs (id) on delete restrict,
  to_client_pack_id uuid not null references public.client_packs (id) on delete restrict,
  from_client_id uuid not null references public.clients (id) on delete restrict,
  to_client_id uuid not null references public.clients (id) on delete restrict,
  session_count integer not null check (session_count > 0),
  transferred_on date not null,
  note text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint pack_session_transfers_distinct_clients check (from_client_id <> to_client_id),
  constraint pack_session_transfers_distinct_packs check (from_client_pack_id <> to_client_pack_id)
);

create index if not exists pack_transfers_from_pack_idx on public.pack_session_transfers (from_client_pack_id);
create index if not exists pack_transfers_to_pack_idx on public.pack_session_transfers (to_client_pack_id);
create index if not exists pack_transfers_from_client_idx on public.pack_session_transfers (from_client_id);
create index if not exists pack_transfers_to_client_idx on public.pack_session_transfers (to_client_id);
create index if not exists pack_transfers_on_idx on public.pack_session_transfers (transferred_on);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'client_packs_origin_transfer_fkey'
  ) then
    alter table public.client_packs
      add constraint client_packs_origin_transfer_fkey
      foreign key (origin_transfer_id) references public.pack_session_transfers (id) on delete set null;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Garde-fou : colonnes cycle de vie uniquement via RPC (app.pack_lifecycle=on)
-- -----------------------------------------------------------------------------

create or replace function public.client_packs_lifecycle_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.pack_lifecycle', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'abandoned' then
      raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
        message = 'Ce pack est abandonné : ses données ne peuvent plus être modifiées.';
    end if;

    if new.transferred_out_sessions is distinct from old.transferred_out_sessions
       or new.forfeited_sessions is distinct from old.forfeited_sessions
       or new.status is distinct from old.status
       or new.abandoned_at is distinct from old.abandoned_at
       or new.abandoned_by is distinct from old.abandoned_by
       or new.abandoned_reason is distinct from old.abandoned_reason
       or new.origin_transfer_id is distinct from old.origin_transfer_id
       or new.origin_client_pack_id is distinct from old.origin_client_pack_id then
      raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
        message = 'Abandon et transfert de séances : utilisez les actions dédiées.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists client_packs_lifecycle_guard_trg on public.client_packs;
create trigger client_packs_lifecycle_guard_trg
  before update on public.client_packs
  for each row execute function public.client_packs_lifecycle_guard();

-- -----------------------------------------------------------------------------
-- Paiements : le plafond tient compte des renonciations ; pack abandonné bloqué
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
  if v_status = 'abandoned' then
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

-- -----------------------------------------------------------------------------
-- Consommation FIFO : total effectif = catalogue − transferts − abandon
-- -----------------------------------------------------------------------------

create or replace function public.client_pack_usage(p_until timestamptz default now())
returns table (client_pack_id uuid, total_sessions integer, booked_sessions integer, used_sessions integer)
language sql stable security invoker set search_path = public as $$
  with tz as (
    select timezone from public.centre_settings where id = 1
  ),
  p as (
    select cp.id, cp.client_id,
      greatest(
        cp.session_count + cp.offered_sessions - cp.transferred_out_sessions - cp.forfeited_sessions,
        0
      ) as total,
      sum(
        greatest(
          cp.session_count + cp.offered_sessions - cp.transferred_out_sessions - cp.forfeited_sessions,
          0
        )
      ) over (partition by cp.client_id order by cp.sold_on, cp.created_at, cp.id) as cum_end,
      min(cp.sold_on) over (partition by cp.client_id) as first_sold
    from public.client_packs cp
  ),
  firsts as (
    select distinct client_id, first_sold from p
  ),
  s as (
    select se.client_id, se.starts_at,
      row_number() over (partition by se.client_id order by se.starts_at, se.id) as rn
    from public.sessions se
    join firsts f on f.client_id = se.client_id
    cross join tz
    where se.appointment_type = 'session'
      and se.status <> 'cancelled'
      and se.starts_at >= (f.first_sold::timestamp at time zone tz.timezone)
  )
  select p.id,
    p.total::integer,
    count(s.rn)::integer,
    count(s.rn) filter (where s.starts_at < p_until)::integer
  from p
  left join s on s.client_id = p.client_id and s.rn > p.cum_end - p.total and s.rn <= p.cum_end
  group by p.id, p.total;
$$;

-- -----------------------------------------------------------------------------
-- Vue résumé : remaining_amount hors renonciations
-- CREATE OR REPLACE VIEW refuse de renommer / réordonner des colonnes (42P16).
-- Ne pas utiliser cp.* : les colonnes ADD COLUMN de client_packs se placeraient
-- avant total_sessions et casseraient la vue existante.
-- Ordre figé (002) puis nouvelles colonnes EN FIN uniquement.
-- -----------------------------------------------------------------------------

create or replace view public.client_pack_summary with (security_invoker = true) as
select
  -- Colonnes d’origine de client_packs (ordre 002 / vue actuelle)
  cp.id,
  cp.client_id,
  cp.pack_id,
  cp.pack_name,
  cp.reference_price,
  cp.session_count,
  cp.offered_sessions,
  cp.agreed_price,
  cp.sold_on,
  cp.notes,
  cp.created_by,
  cp.created_at,
  cp.updated_at,
  -- Colonnes calculées déjà présentes sur la vue
  u.total_sessions,
  u.booked_sessions,
  u.used_sessions,
  coalesce(pay.paid, 0)::numeric(12, 2) as paid_amount,
  greatest(
    cp.agreed_price - coalesce(pay.paid, 0) - coalesce(w.waived, 0),
    0
  )::numeric(12, 2) as remaining_amount,
  pay.last_paid_on,
  -- Nouvelles colonnes (008) — uniquement en fin
  coalesce(w.waived, 0)::numeric(12, 2) as waived_amount,
  cp.transferred_out_sessions,
  cp.forfeited_sessions,
  cp.status,
  cp.abandoned_at,
  cp.abandoned_by,
  cp.abandoned_reason,
  cp.origin_client_pack_id,
  cp.origin_transfer_id
from public.client_packs cp
left join public.client_pack_usage(now()) u on u.client_pack_id = cp.id
left join (
  select client_pack_id, sum(amount) as paid, max(paid_on) as last_paid_on
  from public.pack_payments
  group by client_pack_id
) pay on pay.client_pack_id = cp.id
left join (
  select client_pack_id, sum(amount) as waived
  from public.pack_waivers
  group by client_pack_id
) w on w.client_pack_id = cp.id;

revoke all on public.client_pack_summary from anon;

-- -----------------------------------------------------------------------------
-- RPC abandon (admin)
-- -----------------------------------------------------------------------------

create or replace function public.abandon_client_pack(
  p_client_pack_id uuid,
  p_waived_amount numeric,
  p_reason text,
  p_waived_on date default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_cp public.client_packs%rowtype;
  v_usage record;
  v_paid numeric;
  v_waived numeric;
  v_remaining numeric;
  v_today date;
  v_date date;
  v_reason text := nullif(trim(p_reason), '');
  v_available integer;
  v_waiver_id uuid;
  v_amount numeric := coalesce(p_waived_amount, 0);
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Seul l''administrateur peut abandonner un pack.';
  end if;

  if v_reason is null then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'Indiquez le motif de l''abandon / de la renonciation.';
  end if;

  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  v_date := coalesce(p_waived_on, v_today);
  if v_date > v_today then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'La date de renonciation ne peut pas être dans le futur.';
  end if;

  select * into v_cp from public.client_packs where id = p_client_pack_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR', message = 'Pack introuvable.';
  end if;
  if v_cp.status = 'abandoned' then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR', message = 'Ce pack est déjà abandonné.';
  end if;

  select * into v_usage from public.client_pack_usage(now()) where client_pack_id = v_cp.id;
  v_available := greatest(coalesce(v_usage.total_sessions, 0) - coalesce(v_usage.booked_sessions, 0), 0);

  select coalesce(sum(amount), 0) into v_paid from public.pack_payments where client_pack_id = v_cp.id;
  select coalesce(sum(amount), 0) into v_waived from public.pack_waivers where client_pack_id = v_cp.id;
  v_remaining := greatest(v_cp.agreed_price - v_paid - v_waived, 0);

  if v_amount < 0 then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR', message = 'Le montant renoncé est invalide.';
  end if;
  if v_amount > v_remaining then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = format('Le montant renoncé ne peut pas dépasser le solde restant (%s).', public.money_text(v_remaining));
  end if;
  if v_amount = 0 and v_remaining > 0 then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'Saisissez le montant renoncé (solde à exclure des impayés), ou réglez d''abord le pack.';
  end if;
  if v_available <= 0 and v_amount = 0 and v_remaining = 0 then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'Rien à abandonner : aucune séance restante et aucun solde.';
  end if;

  perform set_config('app.pack_lifecycle', 'on', true);

  v_waiver_id := null;
  if v_amount > 0 then
    insert into public.pack_waivers (client_pack_id, amount, reason, waived_on, created_by)
    values (v_cp.id, v_amount, v_reason, v_date, auth.uid())
    returning id into v_waiver_id;
  end if;

  update public.client_packs set
    forfeited_sessions = forfeited_sessions + v_available,
    status = 'abandoned',
    abandoned_at = now(),
    abandoned_by = auth.uid(),
    abandoned_reason = v_reason
  where id = v_cp.id;

  return coalesce(v_waiver_id, v_cp.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC transfert (staff)
-- -----------------------------------------------------------------------------

create or replace function public.transfer_pack_sessions(
  p_from_client_pack_id uuid,
  p_to_client_id uuid,
  p_session_count integer,
  p_transferred_on date default null,
  p_note text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_from public.client_packs%rowtype;
  v_to_client public.clients%rowtype;
  v_from_client public.clients%rowtype;
  v_usage record;
  v_available integer;
  v_today date;
  v_date date;
  v_to_pack_id uuid;
  v_transfer_id uuid;
  v_note text := nullif(trim(p_note), '');
  v_count integer := coalesce(p_session_count, 0);
begin
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Accès refusé.';
  end if;

  if v_count < 1 then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'Indiquez un nombre de séances à transférer (au moins 1).';
  end if;

  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  v_date := coalesce(p_transferred_on, v_today);
  if v_date > v_today then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'La date de transfert ne peut pas être dans le futur.';
  end if;

  select * into v_from from public.client_packs where id = p_from_client_pack_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR', message = 'Pack d''origine introuvable.';
  end if;
  if v_from.status = 'abandoned' then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'Impossible de transférer des séances depuis un pack abandonné.';
  end if;

  select * into v_from_client from public.clients where id = v_from.client_id;
  select * into v_to_client from public.clients where id = p_to_client_id;
  if not found then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR', message = 'Bénéficiaire introuvable.';
  end if;
  if v_to_client.id = v_from.client_id then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = 'Choisissez un bénéficiaire différent du titulaire du pack.';
  end if;

  select * into v_usage from public.client_pack_usage(now()) where client_pack_id = v_from.id;
  v_available := greatest(coalesce(v_usage.total_sessions, 0) - coalesce(v_usage.booked_sessions, 0), 0);
  if v_count > v_available then
    raise exception using errcode = 'P0001', hint = 'PACK_ERROR',
      message = format(
        'Impossible de transférer %s séance(s) : seulement %s disponible(s) (hors consommées / réservées).',
        v_count, v_available
      );
  end if;

  perform set_config('app.pack_lifecycle', 'on', true);

  insert into public.client_packs (
    client_id, pack_id, pack_name, reference_price, session_count, offered_sessions,
    agreed_price, sold_on, notes, origin_client_pack_id, created_by
  ) values (
    v_to_client.id,
    v_from.pack_id,
    v_from.pack_name,
    0,
    v_count,
    0,
    0,
    v_date,
    concat_ws(
      ' · ',
      format(
        'Transfert de %s séance(s) depuis %s %s — pack du %s',
        v_count,
        v_from_client.first_name,
        v_from_client.last_name,
        to_char(v_from.sold_on, 'DD/MM/YYYY')
      ),
      v_note
    ),
    v_from.id,
    auth.uid()
  )
  returning id into v_to_pack_id;

  insert into public.pack_session_transfers (
    from_client_pack_id, to_client_pack_id, from_client_id, to_client_id,
    session_count, transferred_on, note, created_by
  ) values (
    v_from.id, v_to_pack_id, v_from.client_id, v_to_client.id,
    v_count, v_date, v_note, auth.uid()
  )
  returning id into v_transfer_id;

  update public.client_packs set
    transferred_out_sessions = transferred_out_sessions + v_count
  where id = v_from.id;

  update public.client_packs set origin_transfer_id = v_transfer_id
  where id = v_to_pack_id;

  return v_transfer_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Audit
-- -----------------------------------------------------------------------------

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_old jsonb;
  v_action text;
  v_label text;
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

  insert into public.audit_log (actor_id, actor_name, action, entity, entity_id, label)
  values (
    v_actor,
    coalesce((select full_name from public.profiles where id = v_actor), 'Système'),
    v_action, tg_table_name, v_row ->> 'id', v_label
  );
  return null;
end;
$$;

drop trigger if exists audit_pack_waivers on public.pack_waivers;
create trigger audit_pack_waivers after insert or update or delete on public.pack_waivers
  for each row execute function public.audit_trigger();

drop trigger if exists audit_pack_session_transfers on public.pack_session_transfers;
create trigger audit_pack_session_transfers after insert or update or delete on public.pack_session_transfers
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- Facture : montant net de renonciations (facture déjà émise reste figée — A1)
-- -----------------------------------------------------------------------------

create or replace function public.issue_invoice(
  p_client_pack_id uuid,
  p_issued_on date,
  p_billed_name text,
  p_billed_company text,
  p_billed_ice text,
  p_billed_address text,
  p_notes text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_cp public.client_packs%rowtype;
  v_client public.clients%rowtype;
  v_s public.centre_settings%rowtype;
  v_today date;
  v_date date;
  v_last date;
  v_existing text;
  v_rate numeric;
  v_ht numeric;
  v_paid numeric;
  v_waived numeric;
  v_billed numeric;
  v_payments jsonb;
  v_label text;
  v_detail text;
  v_id uuid;
begin
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Accès refusé.';
  end if;

  select * into v_cp from public.client_packs where id = p_client_pack_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'INVOICE_ERROR', message = 'Pack introuvable.';
  end if;
  select * into v_client from public.clients where id = v_cp.client_id;
  select * into v_s from public.centre_settings where id = 1;

  v_today := (now() at time zone v_s.timezone)::date;
  v_date := coalesce(p_issued_on, v_today);
  if v_date > v_today then
    raise exception using errcode = 'P0001', hint = 'INVOICE_ERROR',
      message = 'La date de la facture ne peut pas être dans le futur.';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.invoices'));
  select max(issued_on) into v_last from public.invoices;
  if v_last is not null and v_date < v_last then
    raise exception using errcode = 'P0001', hint = 'INVOICE_ERROR',
      message = format('La date ne peut pas être antérieure à celle de la dernière facture émise (%s).', to_char(v_last, 'DD/MM/YYYY'));
  end if;

  select number into v_existing from public.invoices where client_pack_id = v_cp.id and status = 'issued';
  if v_existing is not null then
    raise exception using errcode = 'P0001', hint = 'INVOICE_ERROR',
      message = format('La facture %s a déjà été établie pour ce pack. Annulez-la pour en établir une nouvelle.', v_existing);
  end if;

  if coalesce(trim(p_billed_name), '') = '' then
    raise exception using errcode = 'P0001', hint = 'INVOICE_ERROR', message = 'Indiquez le nom du client facturé.';
  end if;

  select coalesce(sum(amount), 0) into v_waived
  from public.pack_waivers where client_pack_id = v_cp.id;
  -- Montant facturé = prix convenu net de renonciations (solde clôturé hors CA).
  v_billed := greatest(v_cp.agreed_price - v_waived, 0);

  v_rate := coalesce(v_s.invoice_tva_rate, 0);
  v_ht := round(v_billed / (1 + v_rate / 100), 2);

  v_label := v_cp.pack_name;
  v_detail := v_cp.session_count || ' séance' || case when v_cp.session_count > 1 then 's' else '' end || ' de neurofeedback'
    || case when v_cp.offered_sessions > 0
         then ' + ' || v_cp.offered_sessions || ' offerte' || case when v_cp.offered_sessions > 1 then 's' else '' end
         else '' end
    || case when v_waived > 0
         then ' · renonciation ' || public.money_text(v_waived)
         else '' end;

  select coalesce(sum(amount), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'receipt_number', receipt_number, 'paid_on', paid_on, 'amount', amount, 'method', method)
           order by paid_on, created_at), '[]'::jsonb)
  into v_paid, v_payments
  from public.pack_payments
  where client_pack_id = v_cp.id and paid_on <= v_date;

  insert into public.invoices (
    number, client_pack_id, client_id, client_code, issued_on, seller,
    billed_name, billed_company, billed_ice, billed_address,
    lines, total_ht, tva_rate, tva_amount, total_ttc, paid_amount, payments, currency, notes
  ) values (
    '', v_cp.id, v_cp.client_id, coalesce(v_client.code, ''), v_date,
    jsonb_build_object(
      'name', coalesce(nullif(trim(v_s.legal_name), ''), v_s.centre_name),
      'centre_name', v_s.centre_name,
      'address', v_s.legal_address, 'phone', v_s.legal_phone, 'email', v_s.legal_email,
      'ice', v_s.legal_ice, 'if', v_s.legal_if, 'rc', v_s.legal_rc,
      'patente', v_s.legal_patente, 'cnss', v_s.legal_cnss,
      'tva_mention', v_s.invoice_tva_mention, 'footer', v_s.invoice_footer),
    trim(p_billed_name), nullif(trim(p_billed_company), ''), nullif(trim(p_billed_ice), ''),
    nullif(trim(p_billed_address), ''),
    jsonb_build_array(jsonb_build_object(
      'label', v_label, 'detail', v_detail, 'quantity', 1, 'amount', v_billed,
      'reference_price', v_cp.reference_price,
      'discount', greatest(v_cp.reference_price - v_billed, 0),
      'waived_amount', v_waived,
      'agreed_price', v_cp.agreed_price)),
    v_ht, v_rate, v_billed - v_ht, v_billed, v_paid, v_payments,
    coalesce(v_s.currency_label, ''), nullif(trim(p_notes), '')
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.issue_invoice(uuid, date, text, text, text, text, text) from public, anon;
grant execute on function public.issue_invoice(uuid, date, text, text, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------

alter table public.pack_waivers enable row level security;
alter table public.pack_session_transfers enable row level security;

drop policy if exists pack_waivers_select on public.pack_waivers;
create policy pack_waivers_select on public.pack_waivers for select to authenticated
  using (public.is_staff());

drop policy if exists pack_transfers_select on public.pack_session_transfers;
create policy pack_transfers_select on public.pack_session_transfers for select to authenticated
  using (public.is_staff());

-- Écritures uniquement via RPC security definer
revoke insert, update, delete on public.pack_waivers from anon, authenticated;
revoke insert, update, delete on public.pack_session_transfers from anon, authenticated;

revoke execute on function public.abandon_client_pack(uuid, numeric, text, date) from public, anon;
revoke execute on function public.transfer_pack_sessions(uuid, uuid, integer, date, text) from public, anon;
grant execute on function public.abandon_client_pack(uuid, numeric, text, date) to authenticated;
grant execute on function public.transfer_pack_sessions(uuid, uuid, integer, date, text) to authenticated;

notify pgrst, 'reload schema';
