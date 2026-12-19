-- =============================================================================
-- NeuroÉquilibre — Migration 009
-- Activités, accompagnement personnel, intervenants, rémunérations, règlements,
-- encaissements de consultations, comptes rendus confidentiels.
-- Additive. Ne pas exécuter en production sans accord explicite.
-- Historique existant rattaché à Neurofeedback. Packs inchangés.
--
-- Décisions Fouad :
--   D1-A pack_coverage_rule = 'fifo' : séances couvertes dans l'ordre,
--     valeur unitaire = prix convenu / total séances y compris offertes.
--   D2-A individual_session_billing = true : tarif saisi sur le RDV,
--     encaissement dédié, rémunération « séance individuelle ».
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Paramètres de règles (D1-A et D2-A)
-- -----------------------------------------------------------------------------

alter table public.centre_settings
  add column if not exists pack_coverage_rule text not null default 'fifo',
  add column if not exists individual_session_billing boolean not null default true;

alter table public.centre_settings
  drop constraint if exists centre_settings_pack_coverage_rule_check,
  add constraint centre_settings_pack_coverage_rule_check
    check (pack_coverage_rule in ('fifo', 'full'));

-- -----------------------------------------------------------------------------
-- Activités et sous-activités
-- -----------------------------------------------------------------------------

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  kind text not null check (kind in ('neurofeedback', 'accompagnement', 'other')),
  requires_subtype boolean not null default false,
  practitioner_optional boolean not null default false,
  consultation_billable boolean not null default false,
  default_consultation_price numeric(12, 2) not null default 0 check (default_consultation_price >= 0),
  default_consultation_minutes integer not null default 45 check (default_consultation_minutes between 5 and 480),
  default_session_minutes integer not null default 45 check (default_session_minutes between 5 and 480),
  default_session_price numeric(12, 2) check (default_session_price is null or default_session_price >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger activities_touch before update on public.activities
  for each row execute function public.touch_updated_at();

create table if not exists public.activity_subtypes (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities (id) on delete restrict,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (activity_id, name)
);

create trigger activity_subtypes_touch before update on public.activity_subtypes
  for each row execute function public.touch_updated_at();

insert into public.activities (
  code, name, kind, requires_subtype, practitioner_optional, consultation_billable,
  default_consultation_price, default_consultation_minutes, default_session_minutes, sort_order
)
select 'neurofeedback', 'Neurofeedback', 'neurofeedback', false, false, false, 0,
  coalesce((select default_session_minutes from public.centre_settings where id = 1), 45),
  coalesce((select default_session_minutes from public.centre_settings where id = 1), 45),
  1
where not exists (select 1 from public.activities where code = 'neurofeedback');

insert into public.activities (
  code, name, kind, requires_subtype, practitioner_optional, consultation_billable,
  default_consultation_price, default_consultation_minutes, default_session_minutes, sort_order
)
select 'accompagnement', 'Accompagnement personnel', 'accompagnement', true, true, true, 300, 60, 60, 2
where not exists (select 1 from public.activities where code = 'accompagnement');

insert into public.activity_subtypes (activity_id, name, sort_order)
select a.id, s.name, s.sort_order
from public.activities a
cross join (values
  ('Psychologie', 1),
  ('Psychothérapie', 2),
  ('Coaching', 3),
  ('Art-thérapie', 4),
  ('Autre', 5)
) as s(name, sort_order)
where a.code = 'accompagnement'
  and not exists (
    select 1 from public.activity_subtypes t where t.activity_id = a.id and t.name = s.name
  );

-- -----------------------------------------------------------------------------
-- Intervenants
-- -----------------------------------------------------------------------------

create table if not exists public.practitioners (
  id uuid primary key default gen_random_uuid(),
  gender text check (gender is null or gender in ('male', 'female')),
  last_name text not null,
  first_name text not null,
  phone text,
  email text,
  address text,
  profession text,
  specialties text,
  qualifications text,
  availability text,
  started_on date,
  ended_on date,
  is_active boolean not null default true,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger practitioners_touch before update on public.practitioners
  for each row execute function public.touch_updated_at();

create index if not exists practitioners_name_idx on public.practitioners (last_name, first_name);

-- Coordonnées bancaires : table séparée, administrateur uniquement.
create table if not exists public.practitioner_bank_details (
  practitioner_id uuid primary key references public.practitioners (id) on delete cascade,
  bank_name text,
  account_holder text,
  rib text,
  updated_at timestamptz not null default now()
);

create table if not exists public.practitioner_scopes (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners (id) on delete cascade,
  activity_id uuid not null references public.activities (id) on delete restrict,
  subtype_id uuid references public.activity_subtypes (id) on delete restrict,
  unique (practitioner_id, activity_id, subtype_id)
);

create table if not exists public.practitioner_rates (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners (id) on delete cascade,
  prestation_kind text not null check (prestation_kind in ('consultation', 'session_individual', 'session_pack')),
  mode text not null check (mode in ('percent', 'fixed')),
  value numeric(12, 2) not null check (value >= 0),
  updated_at timestamptz not null default now(),
  unique (practitioner_id, prestation_kind)
);

create table if not exists public.practitioner_documents (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners (id) on delete cascade,
  kind text not null check (kind in ('cv', 'diploma', 'certificate', 'contract', 'other')),
  file_name text not null,
  storage_path text not null unique,
  mime_type text,
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists practitioner_documents_idx on public.practitioner_documents (practitioner_id);

-- Référent client × activité × sous-activité. Le changement ne réécrit pas l'historique.
create table if not exists public.client_practitioner_refs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  activity_id uuid not null references public.activities (id) on delete restrict,
  subtype_id uuid references public.activity_subtypes (id) on delete restrict,
  practitioner_id uuid not null references public.practitioners (id) on delete restrict,
  updated_at timestamptz not null default now(),
  unique (client_id, activity_id, subtype_id)
);

-- -----------------------------------------------------------------------------
-- Rendez-vous : rattachement activité (historique → Neurofeedback)
-- -----------------------------------------------------------------------------

alter table public.sessions
  add column if not exists activity_id uuid references public.activities (id) on delete restrict,
  add column if not exists subtype_id uuid references public.activity_subtypes (id) on delete restrict,
  add column if not exists practitioner_id uuid references public.practitioners (id) on delete set null,
  add column if not exists client_price numeric(12, 2) check (client_price is null or client_price >= 0),
  add column if not exists price_locked boolean not null default false;

update public.sessions s
set activity_id = a.id
from public.activities a
where s.activity_id is null and a.code = 'neurofeedback';

alter table public.sessions
  alter column activity_id set not null;

create index if not exists sessions_activity_idx on public.sessions (activity_id, starts_at);
create index if not exists sessions_practitioner_idx on public.sessions (practitioner_id, starts_at);
create index if not exists sessions_subtype_idx on public.sessions (subtype_id);

-- Tarif de consultation figé sur le rendez-vous ; le défaut d'activité n'est pas rétroactif.
create or replace function public.sessions_activity_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_act public.activities%rowtype;
begin
  if new.activity_id is null then
    select id into new.activity_id from public.activities where code = 'neurofeedback';
  end if;
  select * into v_act from public.activities where id = new.activity_id;
  if not found then
    raise exception using errcode = 'P0001', hint = 'ACTIVITY_ERROR', message = 'Activité introuvable.';
  end if;
  if v_act.requires_subtype and new.subtype_id is null and coalesce(new.appointment_type, 'session') in ('consultation', 'session') then
    raise exception using errcode = 'P0001', hint = 'ACTIVITY_ERROR',
      message = 'Sélectionnez une sous-activité.';
  end if;
  if not v_act.requires_subtype then
    new.subtype_id := null;
  end if;
  if new.subtype_id is not null and not exists (
    select 1 from public.activity_subtypes t
    where t.id = new.subtype_id and t.activity_id = new.activity_id
  ) then
    raise exception using errcode = 'P0001', hint = 'ACTIVITY_ERROR',
      message = 'La sous-activité ne correspond pas à l''activité.';
  end if;
  if tg_op = 'INSERT' and new.appointment_type = 'consultation' and new.client_price is null then
    new.client_price := case when v_act.consultation_billable then v_act.default_consultation_price else 0 end;
  end if;
  if tg_op = 'INSERT' and new.client_price is null and new.appointment_type = 'session' then
    new.client_price := v_act.default_session_price;
  end if;
  return new;
end;
$$;

drop trigger if exists sessions_aa_activity_defaults on public.sessions;
create trigger sessions_aa_activity_defaults
  before insert or update of activity_id, subtype_id, appointment_type, client_price
  on public.sessions
  for each row execute function public.sessions_activity_defaults();

-- Numérotation : séances Neurofeedback uniquement (ne pas mélanger l'accompagnement).
create or replace function public.renumber_client_sessions(p_client_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  with ranked as (
    select s.id, row_number() over (order by s.starts_at, s.created_at) as rn
    from public.sessions s
    join public.activities a on a.id = s.activity_id
    where s.client_id = p_client_id
      and s.appointment_type = 'session'
      and s.status <> 'cancelled'
      and a.kind = 'neurofeedback'
  )
  update public.sessions s set session_number = ranked.rn
  from ranked
  where s.id = ranked.id and s.session_number is distinct from ranked.rn;

  update public.sessions s set session_number = null
  where s.client_id = p_client_id
    and s.session_number is not null
    and (
      s.appointment_type <> 'session'
      or s.status = 'cancelled'
      or not exists (
        select 1 from public.activities a where a.id = s.activity_id and a.kind = 'neurofeedback'
      )
    );
end;
$$;

-- Conversion : Neurofeedback uniquement.
create or replace function public.convert_consultation_to_session(p_session_id uuid)
returns public.sessions
language plpgsql security definer set search_path = public as $$
declare
  v_row public.sessions%rowtype;
  v_kind text;
begin
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Accès refusé.';
  end if;

  select * into v_row from public.sessions where id = p_session_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'Consultation introuvable.';
  end if;

  select kind into v_kind from public.activities where id = v_row.activity_id;
  if v_kind is distinct from 'neurofeedback' then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'Seule une consultation Neurofeedback peut être convertie en première séance.';
  end if;

  if v_row.appointment_type = 'session' then
    if v_row.consultation_status = 'converted' then
      raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
        message = 'Cette consultation a déjà été convertie en séance.';
    end if;
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'Ce rendez-vous est déjà une séance de neurofeedback.';
  end if;

  if v_row.consultation_status not in ('scheduled', 'completed_not_converted') then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'Impossible de convertir une consultation annulée ou non honorée. Rétablissez-la d''abord.';
  end if;

  if exists (
    select 1 from public.sessions s
    join public.activities a on a.id = s.activity_id
    where s.client_id = v_row.client_id
      and s.id <> v_row.id
      and s.appointment_type = 'session'
      and s.status <> 'cancelled'
      and a.kind = 'neurofeedback'
      and s.starts_at < v_row.starts_at
  ) then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'Conversion impossible : ce client a déjà une séance non annulée avant cette consultation.';
  end if;

  update public.sessions
  set appointment_type = 'session',
      consultation_status = 'converted',
      status = 'completed'::public.session_status,
      converted_at = now(),
      converted_by = auth.uid()
  where id = p_session_id;

  perform public.renumber_client_sessions(v_row.client_id);

  select * into v_row from public.sessions where id = p_session_id;
  if v_row.session_number is distinct from 1 then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'La conversion n''a pas produit la séance n°1. Opération annulée.';
  end if;
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- Encaissements hors pack (consultations facturables, séances individuelles)
-- Distincts de pack_payments. Reçus dans la même série R-.
-- -----------------------------------------------------------------------------

create table if not exists public.appointment_payments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  paid_on date not null,
  method text not null default 'especes'
    check (method in ('especes', 'carte', 'virement', 'cheque', 'autre')),
  note text,
  receipt_number text not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists appointment_payments_session_idx on public.appointment_payments (session_id);
create index if not exists appointment_payments_paid_idx on public.appointment_payments (paid_on);
create unique index if not exists appointment_payments_receipt_unique on public.appointment_payments (receipt_number);

create or replace function public.appointment_payments_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_session public.sessions%rowtype;
  v_paid numeric;
  v_today date;
  v_price numeric;
begin
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Accès refusé.';
  end if;
  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  if new.paid_on > v_today then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'La date de règlement ne peut pas être dans le futur.';
  end if;

  select * into v_session from public.sessions where id = new.session_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR', message = 'Rendez-vous introuvable.';
  end if;
  if v_session.status = 'cancelled' or v_session.consultation_status in ('cancelled', 'no_show') then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'Impossible d''encaisser un rendez-vous annulé ou non honoré.';
  end if;

  v_price := coalesce(v_session.client_price, 0);
  if v_price <= 0 then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = 'Ce rendez-vous n''a pas de tarif à encaisser.';
  end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.appointment_payments
  where session_id = new.session_id and id is distinct from new.id;

  if v_paid + new.amount > v_price then
    raise exception using errcode = 'P0001', hint = 'PAYMENT_ERROR',
      message = format('Le total encaissé ne peut pas dépasser le tarif (%s).', public.money_text(v_price));
  end if;

  if tg_op = 'INSERT' then
    new.receipt_number := public.next_document_number('receipt', v_today);
  else
    new.receipt_number := old.receipt_number;
  end if;
  return new;
end;
$$;

drop trigger if exists appointment_payments_check_trg on public.appointment_payments;
create trigger appointment_payments_check_trg
  before insert or update on public.appointment_payments
  for each row execute function public.appointment_payments_check();

-- -----------------------------------------------------------------------------
-- Rémunérations figées + règlements intervenants
-- -----------------------------------------------------------------------------

create table if not exists public.session_compensations (
  session_id uuid primary key references public.sessions (id) on delete cascade,
  practitioner_id uuid not null references public.practitioners (id) on delete restrict,
  prestation_kind text not null check (prestation_kind in ('consultation', 'session_individual', 'session_pack')),
  client_amount numeric(12, 2) not null default 0,
  mode text not null check (mode in ('percent', 'fixed')),
  rate_value numeric(12, 2) not null,
  compensation_amount numeric(12, 2) not null check (compensation_amount >= 0),
  calculated_at timestamptz not null default now(),
  settled boolean not null default false
);

create table if not exists public.practitioner_settlements (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners (id) on delete restrict,
  paid_on date not null,
  amount numeric(12, 2) not null check (amount > 0),
  method text not null check (method in ('especes', 'cheque', 'virement')),
  reference text,
  comment text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists practitioner_settlements_idx
  on public.practitioner_settlements (practitioner_id, paid_on desc);

create table if not exists public.practitioner_settlement_items (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references public.practitioner_settlements (id) on delete restrict,
  session_id uuid not null references public.sessions (id) on delete restrict,
  amount numeric(12, 2) not null check (amount >= 0),
  unique (session_id)
);

-- Pack auquel une séance est rattachée (même FIFO que client_pack_usage).
create or replace function public.session_pack_id(p_session_id uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_session public.sessions%rowtype;
  v_pack uuid;
begin
  select * into v_session from public.sessions where id = p_session_id;
  if not found or v_session.appointment_type <> 'session' or v_session.status = 'cancelled' then
    return null;
  end if;

  with tz as (
    select timezone from public.centre_settings where id = 1
  ),
  p as (
    select cp.id, cp.client_id,
      greatest(cp.session_count + cp.offered_sessions - cp.transferred_out_sessions - cp.forfeited_sessions, 0) as total,
      sum(greatest(cp.session_count + cp.offered_sessions - cp.transferred_out_sessions - cp.forfeited_sessions, 0))
        over (partition by cp.client_id order by cp.sold_on, cp.created_at, cp.id) as cum_end,
      min(cp.sold_on) over (partition by cp.client_id) as first_sold
    from public.client_packs cp
    where cp.client_id = v_session.client_id
  ),
  firsts as (
    select distinct client_id, first_sold from p
  ),
  s as (
    select se.id,
      row_number() over (order by se.starts_at, se.id) as rn
    from public.sessions se
    join firsts f on f.client_id = se.client_id
    cross join tz
    where se.client_id = v_session.client_id
      and se.appointment_type = 'session'
      and se.status <> 'cancelled'
      and se.starts_at >= (f.first_sold::timestamp at time zone tz.timezone)
  )
  select p.id into v_pack
  from p
  join s on s.id = p_session_id and s.rn > p.cum_end - p.total and s.rn <= p.cum_end
  limit 1;

  return v_pack;
end;
$$;

create or replace function public.pack_unit_price(p_pack_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select case
    when greatest(cp.session_count + cp.offered_sessions, 0) = 0 then 0
    else round(cp.agreed_price / (cp.session_count + cp.offered_sessions), 2)
  end
  from public.client_packs cp
  where cp.id = p_pack_id;
$$;

-- Couverture client d'une prestation réalisée.
-- fifo : encaissements cumulés du pack, ordre chronologique des séances du pack.
-- full : le pack doit être intégralement soldé.
create or replace function public.session_client_covered(p_session_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_session public.sessions%rowtype;
  v_rule text;
  v_pack uuid;
  v_paid numeric;
  v_price numeric;
  v_unit numeric;
  v_rank integer;
  v_needed numeric;
begin
  select * into v_session from public.sessions where id = p_session_id;
  if not found then return false; end if;
  if v_session.status = 'cancelled' or v_session.consultation_status in ('cancelled', 'no_show') then
    return false;
  end if;

  if v_session.appointment_type = 'consultation' then
    v_price := coalesce(v_session.client_price, 0);
    if v_price <= 0 then return true; end if;
    select coalesce(sum(amount), 0) into v_paid
    from public.appointment_payments where session_id = p_session_id;
    return v_paid >= v_price;
  end if;

  v_pack := public.session_pack_id(p_session_id);
  if v_pack is not null then
    select pack_coverage_rule into v_rule from public.centre_settings where id = 1;
    select coalesce(sum(amount), 0) into v_paid from public.pack_payments where client_pack_id = v_pack;
    select agreed_price into v_price from public.client_packs where id = v_pack;
    if coalesce(v_rule, 'fifo') = 'full' then
      return v_paid >= v_price;
    end if;
    v_unit := public.pack_unit_price(v_pack);
    select count(*)::integer into v_rank
    from public.sessions se
    where se.appointment_type = 'session'
      and se.status = 'completed'
      and public.session_pack_id(se.id) = v_pack
      and (se.starts_at, se.id) <= (v_session.starts_at, v_session.id);
    v_needed := round(v_unit * v_rank, 2);
    return v_paid + 0.001 >= v_needed;
  end if;

  -- Séance hors pack
  if not coalesce((select individual_session_billing from public.centre_settings where id = 1), true) then
    return false;
  end if;
  v_price := coalesce(v_session.client_price, 0);
  if v_price <= 0 then return false; end if;
  select coalesce(sum(amount), 0) into v_paid
  from public.appointment_payments where session_id = p_session_id;
  return v_paid >= v_price;
end;
$$;

create or replace function public.ensure_session_compensation(p_session_id uuid)
returns public.session_compensations
language plpgsql security definer set search_path = public as $$
declare
  v_session public.sessions%rowtype;
  v_existing public.session_compensations%rowtype;
  v_rate public.practitioner_rates%rowtype;
  v_kind text;
  v_amount numeric;
  v_comp numeric;
  v_pack uuid;
  v_done boolean;
begin
  select * into v_existing from public.session_compensations where session_id = p_session_id;
  if found and v_existing.settled then
    return v_existing;
  end if;

  select * into v_session from public.sessions where id = p_session_id;
  if not found or v_session.practitioner_id is null then
    delete from public.session_compensations where session_id = p_session_id and not settled;
    return null;
  end if;

  v_done := (
    (v_session.appointment_type = 'consultation' and v_session.consultation_status = 'completed_not_converted')
    or (v_session.appointment_type = 'session' and v_session.status = 'completed')
    or (v_session.appointment_type = 'session' and v_session.consultation_status = 'converted')
  );
  -- Une consultation convertie devient une séance : la rémunération suit la séance.
  if v_session.appointment_type = 'consultation' and v_session.consultation_status <> 'completed_not_converted' then
    if not (v_existing.session_id is not null and v_existing.settled) then
      delete from public.session_compensations where session_id = p_session_id and not settled;
    end if;
    return null;
  end if;
  if v_session.appointment_type = 'session' and v_session.status <> 'completed' and v_session.consultation_status is distinct from 'converted' then
    -- Séance planifiée : pas encore réalisée. converted implique status completed.
    if v_session.status <> 'completed' then
      delete from public.session_compensations where session_id = p_session_id and not settled;
      return null;
    end if;
  end if;
  if not v_done and v_session.status <> 'completed' then
    return null;
  end if;

  if v_session.appointment_type = 'consultation' then
    v_kind := 'consultation';
    v_amount := coalesce(v_session.client_price, 0);
  else
    v_pack := public.session_pack_id(p_session_id);
    if v_pack is not null then
      v_kind := 'session_pack';
      v_amount := public.pack_unit_price(v_pack);
    else
      v_kind := 'session_individual';
      v_amount := coalesce(v_session.client_price, 0);
    end if;
  end if;

  select * into v_rate
  from public.practitioner_rates
  where practitioner_id = v_session.practitioner_id and prestation_kind = v_kind;

  if not found then
    -- Défaut spec : 50 % si aucune condition n'est encore définie.
    v_rate.mode := 'percent';
    v_rate.value := 50;
  end if;

  if v_rate.mode = 'percent' then
    v_comp := round(v_amount * v_rate.value / 100, 2);
  else
    v_comp := v_rate.value;
  end if;

  insert into public.session_compensations (
    session_id, practitioner_id, prestation_kind, client_amount, mode, rate_value, compensation_amount, calculated_at, settled
  ) values (
    p_session_id, v_session.practitioner_id, v_kind, v_amount, v_rate.mode, v_rate.value, v_comp, now(), false
  )
  on conflict (session_id) do update set
    practitioner_id = excluded.practitioner_id,
    prestation_kind = excluded.prestation_kind,
    client_amount = excluded.client_amount,
    mode = excluded.mode,
    rate_value = excluded.rate_value,
    compensation_amount = excluded.compensation_amount,
    calculated_at = now()
  where not public.session_compensations.settled;

  select * into v_existing from public.session_compensations where session_id = p_session_id;
  return v_existing;
end;
$$;

create or replace function public.sessions_compensation_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.ensure_session_compensation(new.id);
  return null;
end;
$$;

drop trigger if exists sessions_compensation_trg on public.sessions;
create trigger sessions_compensation_trg
  after insert or update of practitioner_id, status, consultation_status, client_price, appointment_type
  on public.sessions
  for each row execute function public.sessions_compensation_trg();

-- Règlement atomique : verrou, éligibilité, unicité de séance.
create or replace function public.settle_practitioner(
  p_practitioner_id uuid,
  p_session_ids uuid[],
  p_paid_on date,
  p_method text,
  p_reference text,
  p_comment text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_today date;
  v_id uuid;
  v_total numeric := 0;
  v_sid uuid;
  v_comp public.session_compensations%rowtype;
  v_session public.sessions%rowtype;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Seul l''administrateur peut régler un intervenant.';
  end if;
  if p_method not in ('especes', 'cheque', 'virement') then
    raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
      message = 'Mode de règlement invalide.';
  end if;
  if p_session_ids is null or cardinality(p_session_ids) = 0 then
    raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
      message = 'Sélectionnez au moins une prestation.';
  end if;

  select (now() at time zone timezone)::date into v_today from public.centre_settings where id = 1;
  if p_paid_on > v_today then
    raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
      message = 'La date de règlement ne peut pas être dans le futur.';
  end if;

  perform pg_advisory_xact_lock(hashtext('practitioner-settlement:' || p_practitioner_id::text));

  foreach v_sid in array p_session_ids loop
    perform 1 from public.sessions where id = v_sid for update;
    select * into v_session from public.sessions where id = v_sid;
    if not found or v_session.practitioner_id is distinct from p_practitioner_id then
      raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
        message = 'Une prestation sélectionnée n''appartient pas à cet intervenant.';
    end if;
    if exists (select 1 from public.practitioner_settlement_items where session_id = v_sid) then
      raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
        message = 'Une prestation sélectionnée est déjà réglée.';
    end if;

    -- Conserver la rémunération déjà calculée : un barème modifié ensuite
    -- ne doit pas réécrire le montant au moment du règlement.
    select * into v_comp from public.session_compensations where session_id = v_sid;
    if not found then
      v_comp := public.ensure_session_compensation(v_sid);
    end if;
    if v_comp.session_id is null then
      raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
        message = 'Une prestation sélectionnée n''est pas réalisée.';
    end if;
    if not public.session_client_covered(v_sid) then
      raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
        message = 'Une prestation n''est pas couverte par les encaissements du client.';
    end if;
    v_total := v_total + v_comp.compensation_amount;
  end loop;

  if v_total <= 0 then
    raise exception using errcode = 'P0001', hint = 'SETTLEMENT_ERROR',
      message = 'Le montant du règlement doit être positif.';
  end if;

  insert into public.practitioner_settlements (
    practitioner_id, paid_on, amount, method, reference, comment, created_by
  ) values (
    p_practitioner_id, p_paid_on, v_total, p_method, nullif(trim(p_reference), ''), nullif(trim(p_comment), ''), auth.uid()
  ) returning id into v_id;

  foreach v_sid in array p_session_ids loop
    select * into v_comp from public.session_compensations where session_id = v_sid;
    insert into public.practitioner_settlement_items (settlement_id, session_id, amount)
    values (v_id, v_sid, v_comp.compensation_amount);
    update public.session_compensations set settled = true where session_id = v_sid;
  end loop;

  return v_id;
end;
$$;

-- Vue financière : statut de rémunération. security_invoker + RLS admin sur les tables sensibles.
create or replace view public.practitioner_compensation_rows
with (security_invoker = true) as
select
  s.id as session_id,
  s.practitioner_id,
  s.client_id,
  s.starts_at,
  s.appointment_type,
  s.activity_id,
  s.subtype_id,
  s.status,
  s.consultation_status,
  c.prestation_kind,
  c.client_amount,
  c.compensation_amount,
  c.mode,
  c.rate_value,
  c.settled,
  public.session_client_covered(s.id) as client_covered,
  case
    when s.practitioner_id is null then 'unassigned'
    when c.settled then 'settled'
    when c.session_id is null then 'not_done'
    when not public.session_client_covered(s.id) then 'awaiting_client'
    else 'payable'
  end as pay_status
from public.sessions s
left join public.session_compensations c on c.session_id = s.id
where s.status <> 'cancelled'
  and coalesce(s.consultation_status, '') not in ('cancelled', 'no_show');

-- -----------------------------------------------------------------------------
-- Comptes rendus confidentiels (contenu jamais journalisé)
-- -----------------------------------------------------------------------------

create table if not exists public.confidential_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.sessions (id) on delete restrict,
  client_id uuid not null references public.clients (id) on delete restrict,
  practitioner_id uuid references public.practitioners (id) on delete set null,
  body text not null default '',
  recommendations text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.confidential_report_files (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.confidential_reports (id) on delete cascade,
  file_name text not null,
  storage_path text not null unique,
  mime_type text,
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.confidential_report_audit (
  id bigint generated always as identity primary key,
  report_id uuid,
  session_id uuid,
  actor_id uuid,
  actor_name text,
  action text not null,
  created_at timestamptz not null default now()
);

create or replace function public.confidential_reports_touch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists confidential_reports_touch on public.confidential_reports;
create trigger confidential_reports_touch
  before update on public.confidential_reports
  for each row execute function public.confidential_reports_touch();

create or replace function public.confidential_reports_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.confidential_report_audit (report_id, session_id, actor_id, actor_name, action)
  values (
    coalesce(new.id, old.id),
    coalesce(new.session_id, old.session_id),
    auth.uid(),
    coalesce((select full_name from public.profiles where id = auth.uid()), 'Système'),
    case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end
  );
  return null;
end;
$$;

drop trigger if exists confidential_reports_audit_trg on public.confidential_reports;
create trigger confidential_reports_audit_trg
  after insert or update or delete on public.confidential_reports
  for each row execute function public.confidential_reports_audit();

-- Empêche un non-admin de lire un compte rendu via une jointure accidentelle : pas de policy staff.

-- -----------------------------------------------------------------------------
-- Suppression protégée : activité utilisée → désactivation
-- -----------------------------------------------------------------------------

create or replace function public.delete_activity(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_used boolean;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Réservé à l''administrateur.';
  end if;
  select exists (select 1 from public.sessions where activity_id = p_id)
      or exists (select 1 from public.activity_subtypes where activity_id = p_id)
    into v_used;
  if v_used then
    update public.activities set is_active = false where id = p_id;
    return 'deactivated';
  end if;
  delete from public.activities where id = p_id;
  return 'deleted';
end;
$$;

create or replace function public.delete_activity_subtype(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Réservé à l''administrateur.';
  end if;
  if exists (select 1 from public.sessions where subtype_id = p_id) then
    update public.activity_subtypes set is_active = false where id = p_id;
    return 'deactivated';
  end if;
  delete from public.activity_subtypes where id = p_id;
  return 'deleted';
end;
$$;

-- -----------------------------------------------------------------------------
-- Stockage privé
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('practitioner-documents', 'practitioner-documents', false, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png']),
  ('confidential-reports', 'confidential-reports', false, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists practitioner_documents_storage_admin on storage.objects;
create policy practitioner_documents_storage_admin
  on storage.objects for all to authenticated
  using (bucket_id = 'practitioner-documents' and public.is_admin())
  with check (bucket_id = 'practitioner-documents' and public.is_admin());

drop policy if exists confidential_reports_storage_admin on storage.objects;
create policy confidential_reports_storage_admin
  on storage.objects for all to authenticated
  using (bucket_id = 'confidential-reports' and public.is_admin())
  with check (bucket_id = 'confidential-reports' and public.is_admin());

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------

alter table public.activities enable row level security;
alter table public.activity_subtypes enable row level security;
alter table public.practitioners enable row level security;
alter table public.practitioner_bank_details enable row level security;
alter table public.practitioner_scopes enable row level security;
alter table public.practitioner_rates enable row level security;
alter table public.practitioner_documents enable row level security;
alter table public.client_practitioner_refs enable row level security;
alter table public.appointment_payments enable row level security;
alter table public.session_compensations enable row level security;
alter table public.practitioner_settlements enable row level security;
alter table public.practitioner_settlement_items enable row level security;
alter table public.confidential_reports enable row level security;
alter table public.confidential_report_files enable row level security;
alter table public.confidential_report_audit enable row level security;

create policy activities_select on public.activities for select to authenticated using (public.is_staff());
create policy activities_write on public.activities for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy subtypes_select on public.activity_subtypes for select to authenticated using (public.is_staff());
create policy subtypes_write on public.activity_subtypes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Annuaire : le personnel voit l'identité pour affecter, pas les notes admin.
create policy practitioners_select on public.practitioners for select to authenticated using (public.is_staff());
create policy practitioners_write on public.practitioners for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy practitioner_bank_admin on public.practitioner_bank_details for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy scopes_select on public.practitioner_scopes for select to authenticated using (public.is_staff());
create policy scopes_write on public.practitioner_scopes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy rates_admin on public.practitioner_rates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy documents_admin on public.practitioner_documents for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy refs_select on public.client_practitioner_refs for select to authenticated using (public.is_staff());
create policy refs_write on public.client_practitioner_refs for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy appointment_payments_select on public.appointment_payments for select to authenticated using (public.is_staff());
create policy appointment_payments_insert on public.appointment_payments for insert to authenticated with check (public.is_staff());
create policy appointment_payments_delete on public.appointment_payments for delete to authenticated using (public.is_admin());

create policy compensations_admin on public.session_compensations for select to authenticated using (public.is_admin());
create policy settlements_admin on public.practitioner_settlements for select to authenticated using (public.is_admin());
create policy settlement_items_admin on public.practitioner_settlement_items for select to authenticated using (public.is_admin());

create policy confidential_reports_admin on public.confidential_reports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy confidential_files_admin on public.confidential_report_files for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy confidential_audit_admin on public.confidential_report_audit for select to authenticated
  using (public.is_admin());

revoke insert, update, delete on public.session_compensations from anon, authenticated;
revoke insert, update, delete on public.practitioner_settlements from anon, authenticated;
revoke insert, update, delete on public.practitioner_settlement_items from anon, authenticated;
revoke insert, update, delete on public.confidential_report_audit from anon, authenticated;

-- Notes admin : le personnel ne doit pas les lire. Colonne masquée via une vue d'annuaire.
create or replace view public.practitioner_directory
with (security_invoker = true) as
select id, gender, last_name, first_name, phone, email, profession, specialties,
  started_on, ended_on, is_active
from public.practitioners;

revoke all on public.practitioner_directory from anon;
grant select on public.practitioner_directory to authenticated;
revoke all on public.practitioner_compensation_rows from anon, authenticated;
grant select on public.practitioner_compensation_rows to authenticated;

revoke execute on function public.convert_consultation_to_session(uuid) from public, anon;
grant execute on function public.convert_consultation_to_session(uuid) to authenticated;
revoke execute on function public.settle_practitioner(uuid, uuid[], date, text, text, text) from public, anon;
revoke execute on function public.delete_activity(uuid) from public, anon;
revoke execute on function public.delete_activity_subtype(uuid) from public, anon;
revoke execute on function public.ensure_session_compensation(uuid) from public, anon;
grant execute on function public.settle_practitioner(uuid, uuid[], date, text, text, text) to authenticated;
grant execute on function public.delete_activity(uuid) to authenticated;
grant execute on function public.delete_activity_subtype(uuid) to authenticated;
grant execute on function public.session_client_covered(uuid) to authenticated;
grant execute on function public.session_pack_id(uuid) to authenticated;

-- Le personnel peut lire practitioners (identité) mais admin_notes reste visible via select *.
-- On retire admin_notes de la lecture gestionnaire par policy + vue. L'app staff utilise practitioner_directory.
revoke select on public.practitioners from authenticated;
grant select (
  id, gender, last_name, first_name, phone, email, address, profession, specialties,
  qualifications, availability, started_on, ended_on, is_active, created_at, updated_at
) on public.practitioners to authenticated;

create or replace function public.practitioner_admin_notes(p_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Réservé à l''administrateur.';
  end if;
  return (select admin_notes from public.practitioners where id = p_id);
end;
$$;

revoke execute on function public.practitioner_admin_notes(uuid) from public, anon;
grant execute on function public.practitioner_admin_notes(uuid) to authenticated;

notify pgrst, 'reload schema';
