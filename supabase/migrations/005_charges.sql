-- =============================================================================
-- NeuroÉquilibre — Migration 005
--   · Charges (sorties du centre) avec 3 modes de règlement :
--     caisse, carte_bancaire, application_bancaire
--   · Journalisation (audit_log) + politiques RLS
-- À exécuter une seule fois dans Supabase → SQL Editor, après la migration 004.
-- =============================================================================

create table public.charges (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  label text not null check (length(trim(label)) > 0),
  amount numeric(12, 2) not null check (amount > 0),
  payment_method text not null
    check (payment_method in ('caisse', 'carte_bancaire', 'application_bancaire')),
  category text,
  reference text,
  notes text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index charges_spent_idx on public.charges (spent_on desc, created_at desc);
create index charges_method_idx on public.charges (payment_method, spent_on desc);

create trigger charges_touch before update on public.charges
  for each row execute function public.touch_updated_at();

-- =============================================================================
-- JOURNAL DES ACTIONS
-- =============================================================================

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

  if tg_table_name = 'sessions' and tg_op = 'UPDATE' and v_row ->> 'status' <> v_old ->> 'status' then
    v_action := case v_row ->> 'status'
      when 'cancelled' then 'cancel' when 'completed' then 'complete' else 'restore' end;
  end if;
  if tg_table_name = 'invoices' and tg_op = 'UPDATE' and v_row ->> 'status' = 'cancelled'
     and v_old ->> 'status' <> 'cancelled' then
    v_action := 'cancel';
  end if;

  select timezone into v_tz from public.centre_settings where id = 1;

  v_label := case tg_table_name
    when 'clients' then concat_ws(' ', v_row ->> 'code', '·', v_row ->> 'first_name', v_row ->> 'last_name')
    when 'sessions' then (
      select concat_ws(' · ', c.first_name || ' ' || c.last_name, b.name,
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

create trigger audit_charges after insert or update or delete on public.charges
  for each row execute function public.audit_trigger();

-- =============================================================================
-- SÉCURITÉ (RLS)
-- Gestionnaire et administrateur peuvent consulter, saisir, modifier et supprimer
-- les charges (toutes les actions sont tracées dans audit_log).
-- =============================================================================

alter table public.charges enable row level security;

create policy charges_select on public.charges for select to authenticated using (public.is_staff());
create policy charges_insert on public.charges for insert to authenticated with check (public.is_staff());
create policy charges_update on public.charges for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy charges_delete on public.charges for delete to authenticated using (public.is_staff());

notify pgrst, 'reload schema';
