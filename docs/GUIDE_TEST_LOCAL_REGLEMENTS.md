# Tester règlements et trésorerie en local sans toucher la production

`.env.local` pointe vers **la production**. Ne le modifiez pas. N’utilisez pas `npm run dev` pour cette évolution tant que la migration 010 n’est pas appliquée sur une base de **test**.

PGlite (`npm run test:db`) vérifie le SQL, les droits et les soldes. L’écran Next.js a besoin d’un vrai projet Supabase (Auth, API, Storage).

## 1. Tests SQL jetables (aucun compte distant)

```powershell
cd C:\Users\Fouad\neuroequilibre
git checkout cursor/reglements-tresorerie-1ca3
npm install
npm run test:db
npm run test:smoke
```

`test:db` crée une base Postgres en mémoire, applique `schema.sql` puis les migrations 002 à 008 et 010. Rien n’est écrit sur Supabase.

## 2. Interface : projet Supabase de test

1. Créez un **nouveau** projet Supabase (staging), distinct de la production.
2. SQL Editor, dans l’ordre, une fois chacun :
   1. `supabase/schema.sql`
   2. `002_clients_packs_messages.sql`
   3. `003_client_gender.sql`
   4. `004_messages_i18n_receipts_invoices.sql`
   5. `005_charges.sql`
   6. `006_consultations.sql`
   7. `007_optional_date_of_birth.sql`
   8. `008_pack_abandon_transfer.sql`
   9. `010_payment_edits_cash_transfers.sql`
3. Authentication : créez un admin et un gestionnaire de test. Vérifiez `public.profiles.role`.
4. Copiez `.env.test.local.example` vers `.env.test.local` et collez **uniquement** les clés du projet de test.
5. L’hôte de `NEXT_PUBLIC_SUPABASE_URL` dans `.env.test.local` doit être **différent** de celui de `.env.local`.
6. Créez les comptes de test **sans** lire `.env.local` :

```powershell
node --env-file=.env.test.local scripts/create-user.mjs admin-test@exemple.ma "MotDePasseTest!2026" admin "Admin Test"
node --env-file=.env.test.local scripts/create-user.mjs manager-test@exemple.ma "MotDePasseTest!2026" manager "Manager Test"
```

7. Démarrez l’UI de test :

```powershell
npm run dev:test
```

Ouvrez http://localhost:3000.

## 3. Parcours UI minimum

Compte gestionnaire :

- Clients → fiche → Packs et règlements → Historique des règlements → **Modifier**.
- Changer date, mode, montant, référence, commentaire. Confirmer avant enregistrement.
- Vérifier le reste à payer, l’absence de second reçu, pack et séances inchangés.
- Trésorerie : soldes et historiques visibles. Pas de bouton « Nouveau transfert ».

Compte admin :

- Encaisser 5 500 DH en espèces : la caisse augmente de 5 500 DH.
- Un règlement carte, chèque, virement ou autre augmente le compte bancaire.
- Trésorerie → Nouveau transfert caisse → compte bancaire, 5 500 DH, pièce facultative.
- Caisse −5 500, banque +5 500, trésorerie globale inchangée.
- Transferts aussi possibles caisse ↔ Fouad et banque ↔ Fouad. Les fonds Fouad restent dans la trésorerie globale.
- Les listes de transfert ne proposent que Caisse espèces, Compte bancaire et Fonds détenus par Fouad.
- États → Packs / Balance : le CA et le résultat net ne bougent pas à cause du transfert.
- Modifier puis annuler le transfert : l’historique reste visible.

## 4. Ce qu’il ne faut pas faire

- Ne pas coller le SQL 010 dans le projet de production.
- Ne pas remplacer les clés de `.env.local`.
- Ne pas lancer `npm run dev` contre la production pour tester cette évolution.
- Ne pas déployer sur Vercel.
- Ne pas merger dans `main` sans accord.
