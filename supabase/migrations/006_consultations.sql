-- =============================================================================
-- NeuroÉquilibre — Migration 006
--   · Distinction Consultation (1er RDV nouveau client) vs Séance neurofeedback
--   · Statuts consultation : scheduled, cancelled, no_show,
--     completed_not_converted, converted
--   · Conversion atomique en séance n°1 (convert_consultation_to_session)
--   · Exclusion des consultations de la numérotation et de la consommation packs
-- Strictement additive et rétro-compatible avec la production actuelle.
-- À exécuter une seule fois dans Supabase → SQL Editor, après 005_charges.sql.
-- =============================================================================

alter table public.sessions
  add column if not exists appointment_type text not null default 'session',
  add column if not exists consultation_status text,
  add column if not exists converted_at timestamptz,
  add column if not exists converted_by uuid references auth.users (id) on delete set null;

alter table public.sessions
  drop constraint if exists sessions_appointment_type_check,
  add constraint sessions_appointment_type_check
    check (appointment_type in ('consultation', 'session'));

alter table public.sessions
  drop constraint if exists sessions_consultation_status_check,
  add constraint sessions_consultation_status_check
    check (
      consultation_status is null
      or consultation_status in (
        'scheduled',
        'cancelled',
        'no_show',
        'completed_not_converted',
        'converted'
      )
    );

alter table public.sessions
  drop constraint if exists sessions_consultation_consistency_check,
  add constraint sessions_consultation_consistency_check
    check (
      (
        appointment_type = 'consultation'
        and consultation_status in ('scheduled', 'cancelled', 'no_show', 'completed_not_converted')
      )
      or (
        appointment_type = 'session'
        and (consultation_status is null or consultation_status = 'converted')
      )
    );

create index if not exists sessions_consultations_idx
  on public.sessions (starts_at)
  where consultation_status is not null;

-- Synchronise status et session_number pour les consultations avant sessions_validate_trg
-- (ordre alphabétique des triggers BEFORE : sessions_a_... précède sessions_validate_trg).
create or replace function public.sessions_consultation_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.appointment_type = 'consultation' then
    new.consultation_status := coalesce(new.consultation_status, 'scheduled');
    new.session_number := null;
    new.status := case new.consultation_status
      when 'cancelled' then 'cancelled'::public.session_status
      when 'no_show' then 'cancelled'::public.session_status
      when 'completed_not_converted' then 'completed'::public.session_status
      else 'scheduled'::public.session_status
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists sessions_a_consultation_sync_trg on public.sessions;
create trigger sessions_a_consultation_sync_trg
  before insert or update on public.sessions
  for each row execute function public.sessions_consultation_sync();

-- Numérotation : uniquement les séances de neurofeedback non annulées.
create or replace function public.renumber_client_sessions(p_client_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  with ranked as (
    select id, row_number() over (order by starts_at, created_at) as rn
    from public.sessions
    where client_id = p_client_id
      and appointment_type = 'session'
      and status <> 'cancelled'
  )
  update public.sessions s set session_number = ranked.rn
  from ranked
  where s.id = ranked.id and s.session_number is distinct from ranked.rn;

  update public.sessions set session_number = null
  where client_id = p_client_id
    and (appointment_type <> 'session' or status = 'cancelled')
    and session_number is not null;
end;
$$;

drop trigger if exists sessions_renumber on public.sessions;
create trigger sessions_renumber
  after insert or delete or update of starts_at, status, client_id, appointment_type on public.sessions
  for each row execute function public.sessions_renumber_trg();

-- Consommation des packs : exclut les consultations non converties.
create or replace function public.client_pack_usage(p_until timestamptz default now())
returns table (client_pack_id uuid, total_sessions integer, booked_sessions integer, used_sessions integer)
language sql stable security invoker set search_path = public as $$
  with tz as (
    select timezone from public.centre_settings where id = 1
  ),
  p as (
    select cp.id, cp.client_id,
      cp.session_count + cp.offered_sessions as total,
      sum(cp.session_count + cp.offered_sessions)
        over (partition by cp.client_id order by cp.sold_on, cp.created_at, cp.id) as cum_end,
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

-- Conversion atomique d'une consultation en première séance de neurofeedback.
create or replace function public.convert_consultation_to_session(p_session_id uuid)
returns public.sessions
language plpgsql security definer set search_path = public as $$
declare
  v_row public.sessions%rowtype;
begin
  if not public.is_staff() then
    raise exception using errcode = '42501', message = 'Accès refusé.';
  end if;

  select * into v_row from public.sessions where id = p_session_id for update;
  if not found then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'Consultation introuvable.';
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
    where s.client_id = v_row.client_id
      and s.id <> v_row.id
      and s.appointment_type = 'session'
      and s.status <> 'cancelled'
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

  -- Garantit la séance n°1 sur la même ligne (créneau d'origine inchangé).
  perform public.renumber_client_sessions(v_row.client_id);

  select * into v_row from public.sessions where id = p_session_id;
  if v_row.session_number is distinct from 1 then
    raise exception using errcode = 'P0001', hint = 'CONSULTATION_ERROR',
      message = 'La conversion n''a pas produit la séance n°1. Opération annulée.';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.convert_consultation_to_session(uuid) from public, anon;
grant execute on function public.convert_consultation_to_session(uuid) to authenticated;

-- Journal des actions : prise en charge des consultations et conversions.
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
      public.money_text((v_row ->> 'agreed_price')::numeric))
    when 'pack_payments' then concat_ws(' · ',
      v_row ->> 'receipt_number',
      (select c.first_name || ' ' || c.last_name || ' — ' || cp.pack_name
       from public.client_packs cp join public.clients c on c.id = cp.client_id
       where cp.id = (v_row ->> 'client_pack_id')::uuid),
      public.money_text((v_row ->> 'amount')::numeric),
      to_char((v_row ->> 'paid_on')::date, 'DD/MM/YYYY'))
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

notify pgrst, 'reload schema';
