# Guide de mise en œuvre — Migration `008_pack_abandon_transfer.sql`

Cette migration ajoute l’**abandon de pack** (renonciation de solde) et le **transfert de séances** entre clients.

> **Ne pas exécuter en production sans l’accord explicite de Fouad.**  
> Décisions produit figées : **A1** (facture déjà émise inchangée + avertissement UI ; facture après renonciation = `agreed − waived`) · **B2** (abandon = admin ; transfert = staff).

## Résumé SQL

Fichier : `supabase/migrations/008_pack_abandon_transfer.sql`

| Élément | Rôle |
| --- | --- |
| Colonnes `client_packs` | `status`, `transferred_out_sessions`, `forfeited_sessions`, `abandoned_*`, `origin_*` |
| Table `pack_waivers` | Renonciations **séparées** de `pack_payments` (CA encaissé inchangé) |
| Table `pack_session_transfers` | Historique des transferts (origine + bénéficiaire) |
| Vue `client_pack_summary` | `waived_amount` + `remaining_amount = agreed − paid − waived` |
| `client_pack_usage` | Total effectif = séances − transferts sortants − gel abandon |
| RPC `abandon_client_pack` | Admin ; écrit waiver + gèle le crédit restant |
| RPC `transfer_pack_sessions` | Staff ; débite le titulaire + crée un pack bénéficiaire (prix 0) |
| RPC `issue_invoice` | Montant facturé / snapshot = `agreed_price − waived` (solde = facturé − payé) |

## Étapes recommandées

1. Sauvegarde / dump de la base cible.
2. Optionnel : tester d’abord sur un projet Supabase de staging.
3. Ouvrir **SQL Editor** → coller le contenu de `008_pack_abandon_transfer.sql` → **Run**.
4. Vérifier :

```sql
select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'client_packs'
  and column_name in ('status', 'transferred_out_sessions', 'forfeited_sessions', 'abandoned_at');

select to_regclass('public.pack_waivers') as pack_waivers,
       to_regclass('public.pack_session_transfers') as pack_session_transfers;

select proname from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('abandon_client_pack', 'transfer_pack_sessions');
```

5. Déployer ensuite la version de l’app qui expose les actions « Abandonner » / « Transférer » (après accord prod).

## Comportement après migration

| Action | Qui | Effet |
| --- | --- | --- |
| Abandonner un pack | Admin | Séances restantes inutilisables ; montant renoncé hors impayés ; historique conservé ; facture **déjà** émise **non** modifiée |
| Établir une facture après renonciation | Staff | `total_ttc` / lignes / solde nets de `pack_waivers` ; détail mentionne la renonciation |
| Transférer des séances | Staff | Crédit titulaire ↓ ; pack bénéficiaire (agreed_price = 0) ; paiement reste chez l’acheteur |
| Impayés / États packs | — | Basés sur `remaining_amount` (déjà net de renonciations) |

## Idempotence

Le script utilise `if not exists` / `create or replace` / `drop … if exists` autant que possible ; relancer après succès partiel est en principe sûr, mais préférer un run unique sur dump propre.

### Piège vue `client_pack_summary` (corrigé)

`CREATE OR REPLACE VIEW` **ne peut pas** renommer ni réordonner des colonnes (`42P16`).  
La vue liste explicitement les colonnes d’origine (ordre migration 002), met à jour l’expression de `remaining_amount`, puis **ajoute en fin** : `waived_amount`, `transferred_out_sessions`, `forfeited_sessions`, `status`, `abandoned_*`, `origin_*`.  
Ne pas réintroduire `cp.*` dans cette vue.

### Contrôles post-run (ordre des colonnes)

```sql
select ordinal_position, column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'client_pack_summary'
order by ordinal_position;
-- Attendu (fin) : … paid_amount, remaining_amount, last_paid_on,
--   waived_amount, transferred_out_sessions, forfeited_sessions, status,
--   abandoned_at, abandoned_by, abandoned_reason, origin_client_pack_id, origin_transfer_id
```
