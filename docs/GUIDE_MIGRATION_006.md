# Guide de mise en œuvre — Migration `006_consultations.sql`

Ce guide décrit les étapes à suivre pour appliquer en toute sécurité la migration `supabase/migrations/006_consultations.sql` (distinction **Consultation / Séance**, statuts dédiés, conversion en séance n°1, onglet **Suivi des consultations**).

> **Rappel important** : ne lancez pas la nouvelle version de l’application (`npm run dev` ou déploiement Vercel) avant d’avoir exécuté `006_consultations.sql` sur la base cible, car le code applicatif interroge les nouvelles colonnes (`appointment_type`, `consultation_status`, `converted_at`, `converted_by`).

---

## 1. Sauvegarde préalable de la base de données (obligatoire)

Avant toute intervention sur la base de production, réalisez une sauvegarde complète. Les options disponibles dépendent de votre plan Supabase :

### Option A — Sauvegarde automatique / manuelle depuis le Dashboard Supabase (Plan Pro et supérieur)
1. Ouvrez le projet dans le **Dashboard Supabase** → **Database** → **Backups**.
2. Sur un plan **Pro** (ou supérieur), des sauvegardes quotidiennes automatiques sont disponibles (et le *Point-in-Time Recovery* si activé).
3. Notez l’heure du dernier backup sain avant d’appliquer la migration (ou déclenchez un backup manuel si disponible).
4. **Attention (Plan Free)** : le plan gratuit Supabase **ne propose pas** de sauvegardes téléchargeables ni de restauration automatique depuis le dashboard. Utilisez impérativement l’Option B ou C ci-dessous.

### Option B — Dump complet PostgreSQL via `pg_dump` (Plan Free ou Pro — recommandé)
Si vous disposez de PostgreSQL / `pg_dump` en local et de la chaîne de connexion directe (*Database Settings → Connection string → URI / Session pooler*) :

```bash
# Sauvegarde complète (schéma + données du schéma public)
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-acl -F c -f backup_neuroequilibre_avant_006.dump

# Optionnel : export SQL lisible en texte clair
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-acl -f backup_neuroequilibre_avant_006.sql
```

### Option C — Export CSV manuel depuis le Table Editor Supabase (Plan Free sans `pg_dump`)
Dans **Dashboard Supabase → Table Editor**, sélectionnez chaque table critique puis cliquez sur **Export → Export as CSV** :
- **Tables prioritaires** : `sessions`, `clients`, `client_packs`, `pack_payments`, `invoices`, `assessments`, `assessment_responses`
- **Tables complémentaires** : `charges`, `client_status_changes`, `boxes`, `box_blocks`, `packs`, `centre_settings`, `acquisition_sources`, `audit_log`

---

## 2. Option : tester d’abord sur un environnement séparé (sans toucher à la production)

### Choix 1 — Nouveau projet Supabase gratuit (disponible sur tous les plans)
1. Créez un nouveau projet Supabase dédié (ex. `neuroequilibre-staging`).
2. Ouvrez **SQL Editor** dans ce projet de test et exécutez dans l’ordre exact :
   1. `supabase/schema.sql`
   2. `supabase/migrations/002_clients_packs_messages.sql`
   3. `supabase/migrations/003_client_gender.sql`
   4. `supabase/migrations/004_messages_i18n_receipts_invoices.sql`
   5. `supabase/migrations/005_charges.sql`
   6. `supabase/migrations/006_consultations.sql`
3. Dans **Authentication → Users**, créez un utilisateur admin de test (et vérifiez son rôle `admin` dans `public.profiles`).
4. En local, sauvegardez votre `.env.local` de production ou utilisez temporairement les clés du projet de test (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) dans `.env.local` **uniquement le temps du test**, puis lancez `npm run dev`.
5. Pensez à remettre les clés de production dans `.env.local` (et à ne jamais commiter `.env.local`).

### Choix 2 — Supabase Branching (uniquement si Plan Pro avec intégration GitHub activée)
- Si votre projet est sur un plan Pro avec *Branching*, vous pouvez créer une branche de preview Supabase qui clone le schéma et y tester `006_consultations.sql` avec une copie isolée des variables d’environnement.

### Évaluation honnête de la charge de travail
- **Si vous avez déjà des données sensibles en production et que vous êtes sur un plan Free** : monter un projet Supabase gratuit de test prend **environ 10 à 15 minutes** (exécution des 6 fichiers SQL + création d’un compte staff + test manuel de réservation/conversion). C’est **tout à fait réaliste** et fortement conseillé si vous voulez valider l’UI avec de fausses données avant la prod.
- **Note** : la migration `006_consultations.sql` est **strictement additive**, idempotente et ne modifie aucune ligne existante (`default 'session'`, `consultation_status = null` sur l’existant). Même en l’appliquant directement après sauvegarde, l’ancienne application continue de lire toutes les séances existantes sans erreur.

---

## 3. Exécution de `006_consultations.sql` dans le SQL Editor

1. Ouvrez le **Dashboard Supabase** du projet cible → **SQL Editor** → **New query**.
2. Copiez l’intégralité du fichier `supabase/migrations/006_consultations.sql`.
3. Cliquez sur **Run**.
4. Vérifiez que l’exécution se termine sans erreur (`Success. No rows returned` ou message de succès).
   - La dernière ligne (`notify pgrst, 'reload schema';`) force PostgREST à recharger immédiatement les nouvelles colonnes et la RPC `convert_consultation_to_session`.

---

## 4. Requêtes de vérification avant / après

> **Important (SQL Editor Supabase)** : l’éditeur n’affiche que le résultat de la **dernière** instruction d’un script. Chaque script ci-dessous est donc écrit comme **une seule requête `SELECT`** qui renvoie un tableau (colonnes `indicateur` et `valeur`). Ils sont strictement en lecture seule (aucun `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`) et n’utilisent ni mot de passe ni clé.
>
> Pour la comparaison, `client_pack_usage` est appelée avec une **date fixe** (`2026-12-05 00:00:00+01`) afin que « séances consommées » ne varie pas avec l’heure. Exécutez « Avant » puis « Après » **sans saisir de nouveau rendez-vous ni règlement entre les deux**.

### A. À exécuter **AVANT** `006_consultations.sql` (copiez le tableau obtenu)

```sql
-- AVANT 006 : lecture seule (une seule requête SELECT)
select '01 clients - total' as indicateur, count(*)::text as valeur from public.clients
union all select '02 sessions - total', count(*)::text from public.sessions
union all select '03 sessions - non annulees', count(*)::text from public.sessions where status <> 'cancelled'
union all select '04 sessions - annulees', count(*)::text from public.sessions where status = 'cancelled'
union all select '05 sessions - somme des session_number', coalesce(sum(session_number), 0)::text from public.sessions
union all select '06 sessions - session_number max', coalesce(max(session_number), 0)::text from public.sessions
union all select '07 sessions non annulees sans numero (attendu 0)', count(*)::text from public.sessions where status <> 'cancelled' and session_number is null
union all select '08 sessions - empreinte md5',
  md5(coalesce(string_agg(concat_ws('|', id, client_id, box_id, extract(epoch from starts_at), duration_minutes, status, session_number), ';' order by id), ''))
  from public.sessions
union all select '09 client_packs - total', count(*)::text from public.client_packs
union all select '10 client_packs - somme prix convenu', coalesce(sum(agreed_price), 0)::text from public.client_packs
union all select '11 client_packs - seances vendues + offertes', coalesce(sum(session_count + offered_sessions), 0)::text from public.client_packs
union all select '12 client_packs - empreinte md5',
  md5(coalesce(string_agg(concat_ws('|', id, client_id, pack_name, session_count, offered_sessions, agreed_price, sold_on), ';' order by id), ''))
  from public.client_packs
union all select '13 pack_payments - total', count(*)::text from public.pack_payments
union all select '14 pack_payments - somme encaissee (CA)', coalesce(sum(amount), 0)::text from public.pack_payments
union all select '15 pack_payments - empreinte md5',
  md5(coalesce(string_agg(concat_ws('|', id, client_pack_id, amount, paid_on, method), ';' order by id), ''))
  from public.pack_payments
union all select '16 packs - seances totales (client_pack_usage)', coalesce(sum(total_sessions), 0)::text
  from public.client_pack_usage(timestamptz '2026-12-05 00:00:00+01')
union all select '17 packs - seances reservees (client_pack_usage)', coalesce(sum(booked_sessions), 0)::text
  from public.client_pack_usage(timestamptz '2026-12-05 00:00:00+01')
union all select '18 packs - seances consommees au 2026-12-05', coalesce(sum(used_sessions), 0)::text
  from public.client_pack_usage(timestamptz '2026-12-05 00:00:00+01')
union all select '19 invoices - total', count(*)::text from public.invoices
union all select '20 invoices - somme TTC', coalesce(sum(total_ttc), 0)::text from public.invoices
union all select '21 charges - total', count(*)::text from public.charges
union all select '22 charges - somme', coalesce(sum(amount), 0)::text from public.charges
order by 1;
```

**Ce que Fouad doit noter (valeurs de référence issues de la sauvegarde du 4 décembre 2026)** :

| Ligne | Indicateur | Valeur attendue (sauvegarde) | À retenir |
|---|---|---|---|
| 01 | Clients | 77 | Nombre de fiches clients à retrouver identique après migration. |
| 02 | Séances – total | 146 | Total de lignes `sessions` (toutes les séances actuelles resteront des séances). |
| 03 | Séances non annulées | 108 | Séances planifiées (11) + réalisées (97). |
| 04 | Séances annulées | 38 | Les annulées doivent rester 38 après migration. |
| 05 | Somme des `session_number` | 304 | Preuve que la numérotation n’a pas changé. |
| 06 | `session_number` max | 11 | Plus grand numéro de séance d’un client. |
| 07 | Non annulées sans numéro | 0 | Doit rester à 0. |
| 08 | Empreinte md5 des séances | (valeur propre à votre base) | **Notez-la entièrement** : si elle est identique après migration, aucune séance (client, box, heure, durée, statut, numéro) n’a bougé. |
| 09 | Packs vendus | 21 | Nombre de lignes `client_packs`. |
| 10 | Somme prix convenu | 35840.00 | Montant total convenu des packs. |
| 11 | Séances vendues + offertes | 183 | Total de séances de packs. |
| 12 | Empreinte md5 des packs | (valeur propre) | À noter et comparer. |
| 13 | Paiements | 17 | Nombre de lignes `pack_payments`. |
| 14 | Somme encaissée (chiffre d’affaires) | 20440.00 | Le CA encaissé doit rester exactement identique. |
| 15 | Empreinte md5 des paiements | (valeur propre) | À noter et comparer. |
| 16 | Séances totales des packs | 183 | Doit être égal à la ligne 11. |
| 17 | Séances réservées des packs | 61 | Séances rattachées aux packs, doit rester identique. |
| 18 | Séances consommées au 05/12/2026 | 59 | Consommation des packs à date fixe, doit rester identique. |
| 19 | Factures | 1 | Nombre de factures. |
| 20 | Somme TTC factures | 3600.00 | Total TTC des factures. |
| 21 | Charges | 2 | Nombre de charges. |
| 22 | Somme des charges | 450.00 | Total des charges. |

*(Restant dû sur les packs au moment de la sauvegarde : 15 400,00 ; réglé : 20 440,00 — pour information, ces totaux ne figurent pas dans le script.)*

### B. À exécuter **APRÈS** `006_consultations.sql` (toutes les lignes 01 à 22 doivent être identiques à « Avant »)

```sql
-- APRES 006 : lecture seule (une seule requête SELECT)
select '01 clients - total' as indicateur, count(*)::text as valeur from public.clients
union all select '02 sessions - total', count(*)::text from public.sessions
union all select '03 sessions - non annulees', count(*)::text from public.sessions where status <> 'cancelled'
union all select '04 sessions - annulees', count(*)::text from public.sessions where status = 'cancelled'
union all select '05 sessions - somme des session_number', coalesce(sum(session_number), 0)::text from public.sessions
union all select '06 sessions - session_number max', coalesce(max(session_number), 0)::text from public.sessions
union all select '07 sessions non annulees sans numero (attendu 0)', count(*)::text from public.sessions where status <> 'cancelled' and session_number is null
union all select '08 sessions - empreinte md5',
  md5(coalesce(string_agg(concat_ws('|', id, client_id, box_id, extract(epoch from starts_at), duration_minutes, status, session_number), ';' order by id), ''))
  from public.sessions
union all select '09 client_packs - total', count(*)::text from public.client_packs
union all select '10 client_packs - somme prix convenu', coalesce(sum(agreed_price), 0)::text from public.client_packs
union all select '11 client_packs - seances vendues + offertes', coalesce(sum(session_count + offered_sessions), 0)::text from public.client_packs
union all select '12 client_packs - empreinte md5',
  md5(coalesce(string_agg(concat_ws('|', id, client_id, pack_name, session_count, offered_sessions, agreed_price, sold_on), ';' order by id), ''))
  from public.client_packs
union all select '13 pack_payments - total', count(*)::text from public.pack_payments
union all select '14 pack_payments - somme encaissee (CA)', coalesce(sum(amount), 0)::text from public.pack_payments
union all select '15 pack_payments - empreinte md5',
  md5(coalesce(string_agg(concat_ws('|', id, client_pack_id, amount, paid_on, method), ';' order by id), ''))
  from public.pack_payments
union all select '16 packs - seances totales (client_pack_usage)', coalesce(sum(total_sessions), 0)::text
  from public.client_pack_usage(timestamptz '2026-12-05 00:00:00+01')
union all select '17 packs - seances reservees (client_pack_usage)', coalesce(sum(booked_sessions), 0)::text
  from public.client_pack_usage(timestamptz '2026-12-05 00:00:00+01')
union all select '18 packs - seances consommees au 2026-12-05', coalesce(sum(used_sessions), 0)::text
  from public.client_pack_usage(timestamptz '2026-12-05 00:00:00+01')
union all select '19 invoices - total', count(*)::text from public.invoices
union all select '20 invoices - somme TTC', coalesce(sum(total_ttc), 0)::text from public.invoices
union all select '21 charges - total', count(*)::text from public.charges
union all select '22 charges - somme', coalesce(sum(amount), 0)::text from public.charges
union all select 'A1 sessions de type session (attendu = ligne 02)', count(*)::text from public.sessions where appointment_type = 'session'
union all select 'A2 consultations (attendu 0)', count(*)::text from public.sessions where appointment_type = 'consultation'
union all select 'A3 colonnes ajoutees (attendu 4)', count(*)::text from information_schema.columns
  where table_schema = 'public' and table_name = 'sessions'
    and column_name in ('appointment_type', 'consultation_status', 'converted_at', 'converted_by')
union all select 'A4 fonctions ajoutees (attendu 2)', count(*)::text from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname in ('convert_consultation_to_session', 'sessions_consultation_sync')
union all select 'A5 trigger sessions_a_consultation_sync_trg (attendu 1)', count(*)::text from pg_trigger
  where tgname = 'sessions_a_consultation_sync_trg' and not tgisinternal
order by 1;
```

**Résultat attendu** : les lignes **01 à 22 sont identiques à « Avant »** (y compris les trois empreintes md5 des lignes 08, 12 et 15), `A1` = ligne 02, `A2` = 0, `A3` = 4, `A4` = 2, `A5` = 1. Toute différence sur 01–22 signifie qu’une donnée existante a changé : arrêtez-vous et consultez le plan de retour arrière (section 5).

---

## 5. Plan de retour arrière (Rollback)

En cas de besoin, voici le SQL de retour arrière propre.

> **Attention** : si de nouvelles consultations ont déjà été saisies après la migration (`appointment_type = 'consultation'`), vérifiez-les d’abord avec `select id, client_id, starts_at, consultation_status from public.sessions where appointment_type = 'consultation';` et décidez si vous souhaitez les supprimer ou les passer en `session` avant de retirer les colonnes.

**Étape 1 — à exécuter SEULE d’abord** (lecture seule ; l’éditeur n’affiche que le dernier résultat d’un script) :

```sql
select count(*) as consultations_existantes
from public.sessions
where appointment_type = 'consultation';
```

Si le résultat est 0, passez à l’étape 2. Sinon, décidez au cas par cas (voir l’attention ci-dessus).

**Étape 2 — rollback proprement dit** (modifie la base : à n’exécuter qu’en cas de besoin, après sauvegarde) :

```sql
-- Optionnel, uniquement si les consultations existantes sont des données de test à supprimer :
-- delete from public.sessions where appointment_type = 'consultation';

drop function if exists public.convert_consultation_to_session(uuid);
drop trigger if exists sessions_a_consultation_sync_trg on public.sessions;
drop function if exists public.sessions_consultation_sync();

drop index if exists public.sessions_consultations_idx;

alter table public.sessions
  drop constraint if exists sessions_consultation_consistency_check,
  drop constraint if exists sessions_consultation_status_check,
  drop constraint if exists sessions_appointment_type_check;

-- Restaurer renumber_client_sessions sans filtre appointment_type
create or replace function public.renumber_client_sessions(p_client_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  with ranked as (
    select id, row_number() over (order by starts_at, created_at) as rn
    from public.sessions
    where client_id = p_client_id and status <> 'cancelled'
  )
  update public.sessions s set session_number = ranked.rn
  from ranked
  where s.id = ranked.id and s.session_number is distinct from ranked.rn;

  update public.sessions set session_number = null
  where client_id = p_client_id and status = 'cancelled' and session_number is not null;
end;
$$;

drop trigger if exists sessions_renumber on public.sessions;
create trigger sessions_renumber
  after insert or delete or update of starts_at, status, client_id on public.sessions
  for each row execute function public.sessions_renumber_trg();

-- Restaurer client_pack_usage sans filtre appointment_type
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
    where se.status <> 'cancelled'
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

-- Supprimer les colonnes ajoutées
alter table public.sessions
  drop column if exists converted_by,
  drop column if exists converted_at,
  drop column if exists consultation_status,
  drop column if exists appointment_type;

notify pgrst, 'reload schema';
```

*(Notes : (1) en cas de rollback, revenez aussi à la version précédente du code applicatif, qui ne connaît pas les nouvelles colonnes. (2) `audit_trigger()` reste fonctionnelle sans les colonnes supprimées (elle lit le JSON de la ligne) ; par propreté, vous pouvez réexécuter le bloc `create or replace function public.audit_trigger()` de `005_charges.sql`. (3) Les séances converties (`converted`) restent de vraies séances avec leur numéro : elles ne sont pas supprimées par ce rollback. (4) Les consultations restantes, si vous ne les supprimez pas à l’étape 2, deviendraient de simples « séances » (planifiées ou annulées) après suppression des colonnes : supprimez-les d’abord si ce sont des données de test.)*

---

## 6. Quand lancer les tests locaux et quoi tester

Une fois `006_consultations.sql` exécuté avec succès sur la base cible (test ou prod), lancez :

```bash
npm run dev
```

Puis vérifiez les scénarios suivants :
1. **Données existantes intactes** : ouvrez `/clients` et un dossier client existant ; vérifiez le nombre de séances, les numéros `Séance n°X`, les packs consommés et le tableau de bord (`/`).
2. **Nouveau client → Consultation** : créez un client de test (ou sélectionnez un client sans rendez-vous), ouvrez `/sessions/new` → vérifiez le bandeau « Consultation » ; réservez → vérifiez qu’il apparaît **en bleu** dans `/planning` et que son compteur `Séances` reste à `0` dans `/clients`.
3. **Statuts consultation** :
   - Marquez une consultation **Non honorée** ou **Annulée** → elle reste visible **en orange** dans `/planning`, libère le créneau, et reste dans l’historique client.
   - Rétablissez-la en **Planifiée** → elle redevient **bleue**.
   - Marquez une consultation **Réalisée non convertie** → elle reste **bleue**, hors séances.
4. **Conversion en séance** : sur la fiche consultation, cliquez sur **« Convertir en séance »** → elle passe automatiquement **du bleu au vert** dans `/planning`, devient **Séance n°1** sans créer de doublon ni double encaissement, et affiche la trace « Convertie depuis la consultation initiale ».
5. **Rendez-vous suivant** : réservez un nouveau rendez-vous pour ce même client → il est créé directement comme **Séance** (`Séance n°2`, en vert).
6. **Séance annulée** : annulez une séance de neurofeedback → elle apparaît **en vert avec texte barré**.
7. **États → Suivi des consultations** : vérifiez l’ordre des onglets (le nouvel onglet juste avant **Anniversaires**, qui est en dernier), les 10 indicateurs, les filtres (`Aujourd’hui`, `Cette semaine`, `Ce mois-ci`, `Cette année`, `Personnalisée`), l’exclusion des `Planifiées` dans les taux, la gestion propre du `—` en cas de division par zéro, et les exports CSV / PDF. Vérifiez aussi que **Packs vendus**, **Charges** et **Balance** fonctionnent normalement.
