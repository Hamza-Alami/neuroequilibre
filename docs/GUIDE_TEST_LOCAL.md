# Tester NeuroÉquilibre en local sans toucher la production

Ce guide permet de jouer l’interface **Activités et intervenants** sans pointer `.env.local` vers un autre projet, et sans appliquer la migration 009 sur la base de production.

La machine de développement actuelle a un `.env.local` branché sur **la production**. Ne le modifiez pas. `npm run dev` parle donc encore à la prod : **ne lancez pas** l’UI nouvelle avec `npm run dev` tant que la 009 n’est pas appliquée sur une base de **test**.

PGlite (`npm run test:db`) vérifie le SQL, les RLS et les calculs. L’écran Next.js a besoin d’un vrai projet Supabase (Auth, API, Storage).

## 1. Tests SQL jetables (aucun compte distant)

```powershell
cd C:\Users\Fouad\neuroequilibre
git checkout cursor/activites-intervenants-e768
npm install
npm run test:db
npm run test:smoke
```

`test:db` crée une base Postgres en mémoire, applique `schema.sql` puis les migrations 002 à 009, et joue les scénarios de la spec §17. Rien n’est écrit sur Supabase.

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
   9. `009_activities_practitioners.sql`
3. Authentication : créez un admin et un gestionnaire de test. Vérifiez `public.profiles.role`.
4. Copiez `.env.test.local.example` vers `.env.test.local` et collez **uniquement** les clés du projet de test.
5. Contrôle : l’hôte de `NEXT_PUBLIC_SUPABASE_URL` dans `.env.test.local` doit être **différent** de celui de `.env.local`. Le lanceur refuse de démarrer s’ils sont identiques.
6. Créez les comptes de test **sans** lire `.env.local` :

```powershell
node --env-file=.env.test.local scripts/create-user.mjs admin-test@exemple.ma "MotDePasseTest!2026" admin "Admin Test"
node --env-file=.env.test.local scripts/create-user.mjs manager-test@exemple.ma "MotDePasseTest!2026" manager "Manager Test"
```

7. Démarrez l’UI de test (`.env.local` reste intact) :

```powershell
npm run dev:test
```

Ouvrez http://localhost:3000 et connectez-vous avec les comptes de test.

## 3. Parcours UI minimum

Compte admin :

- Paramètres → Activités : Neurofeedback, Accompagnement, sous-activités, tarif 300 DH.
- Intervenants → fiche : genre, nom, prénom, téléphone, e-mail, adresse, profession, spécialités, diplômes, disponibilités, dates, statut, observations, activités, banque.
- Documents : CV et diplôme PDF/JPG/PNG.
- Réservation Neurofeedback gratuite, conversion en séance n°1.
- Réservation Accompagnement 300 DH, tarif modifiable, sans intervenant puis affectation.
- Pack, paiement partiel, règlement intervenant bloqué puis autorisé (FIFO).
- Séance individuelle hors pack : tarif sur le rendez-vous, encaissement, règlement.
- Compte rendu confidentiel sur une séance d’accompagnement.
- Planning : bleu / vert / mauve / rose / orange.
- États → Activités.

Compte gestionnaire :

- Réservation et affectation possibles.
- Pas d’accès aux comptes rendus, documents, barèmes, règlements.
- Dans l’onglet réseau du navigateur, un `select` sur `confidential_reports` doit renvoyer 0 ligne.

## 4. Ce qu’il ne faut pas faire

- Ne pas coller le SQL 009 dans le projet de production.
- Ne pas remplacer les clés de `.env.local`.
- Ne pas déployer sur Vercel.
- Ne pas merger dans `main` sans accord.
