# Guide de mise en œuvre — Migration `010_payment_edits_cash_transfers.sql`

Cette migration permet de **modifier un règlement déjà enregistré** et d’enregistrer des **transferts internes de trésorerie**.

> **Ne pas exécuter en production sans l’accord explicite de Fouad.**  
> Numérotée **010** : la 009 est réservée à la PR Activités et intervenants (non fusionnée). Cette migration ne dépend que de 002 → 008.

Dépôt local : `C:\Users\Fouad\neuroequilibre`  
Branche : `cursor/reglements-tresorerie-1ca3`

Tests SQL jetables : `npm run test:db`  
Interface locale hors prod : [`GUIDE_TEST_LOCAL_REGLEMENTS.md`](./GUIDE_TEST_LOCAL_REGLEMENTS.md) et `npm run dev:test`

## Résumé SQL

Fichier : `supabase/migrations/010_payment_edits_cash_transfers.sql`

| Élément | Rôle |
| --- | --- |
| Colonne `pack_payments.reference` | Référence facultative ; les lignes historiques restent intactes |
| `payments_update` | Tous les utilisateurs staff peuvent modifier un règlement |
| RPC `update_pack_payment` | Met à jour date, mode, montant, référence, commentaire ; reçu et pack inchangés |
| `pack_payment_edits` | Utilisateur, date/heure, anciennes et nouvelles valeurs |
| `cash_transfers` | Un transfert = une ligne (débit source + crédit destinataire) |
| RPC `create_cash_transfer` / `update_cash_transfer` / `cancel_cash_transfer` | Admin uniquement ; `request_id` unique anti double envoi |
| `treasury_balance` / `treasury_balances` | Soldes caisse, banque, fonds Fouad, total |
| Vue `treasury_movements` | Historique règlements, charges et transferts |
| Bucket `cash-transfer-docs` | Pièce justificative facultative, privé |

Les comptes de trésorerie sont distincts des modes de règlement : **Caisse espèces**, **Compte bancaire**, **Fonds détenus par Fouad**. Transferts autorisés dans les deux sens entre ces trois comptes. Carte, chèque et virement restent des modes de règlement, pas des comptes de transfert.

Correspondance des soldes : espèces → caisse ; carte, chèque, virement, autre → banque ; charges caisse → caisse ; charges carte ou application bancaire → banque. Les fonds Fouad ne bougent que par transfert et restent dans la trésorerie globale.

Un transfert n’écrit ni dans `pack_payments` ni dans `charges` : CA, charges et résultat net restent calculés comme avant.

## Étapes production (après accord uniquement)

1. Sauvegarde de la base cible.
2. Avoir d’abord validé sur un projet Supabase de **test** (`GUIDE_TEST_LOCAL_REGLEMENTS.md`). Ne pas modifier `.env.local`.
3. SQL Editor → coller `010_payment_edits_cash_transfers.sql` → Run. Une seule fois, après la 008 (et après la 009 si elle a déjà été appliquée).
4. Vérifier :

```sql
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'pack_payments' and column_name = 'reference';
select polname from pg_policy where polrelid = 'public.pack_payments'::regclass;
select * from public.treasury_balances();
select id, public from storage.buckets where id = 'cash-transfer-docs';
```

5. Contrôler qu’un gestionnaire peut exécuter `update_pack_payment` et qu’il est refusé sur `create_cash_transfer`.

Ne pas déployer sur Vercel avant validation locale.
