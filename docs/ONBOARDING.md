# Onboarding — NeuroÉquilibre

Guide pour collaborer sur l’app (FR + EN).  
_Handoff guide for editing the NeuroÉquilibre centre app._

**Ami déjà set up (Windows + Cursor local)** → guide court : [`FRIEND_SETUP.md`](./FRIEND_SETUP.md)  
**Propriétaire — quoi envoyer en privé** → [`WHAT_TO_SEND.md`](./WHAT_TO_SEND.md)

---

## 1. Qu’est-ce que c’est ? / What is this?

**NeuroÉquilibre** est l’application interne du centre de neurofeedback : clients (KYC), réservation de séances par box, planning, questionnaire d’évaluation, packs / règlements, messages (WhatsApp / e-mail), reçus & factures, exports PDF/CSV.

Stack : **Next.js 16** · React 19 · TypeScript · Tailwind CSS 4 · **Supabase** (PostgreSQL, Auth, RLS) · déploiement **Vercel**.

- Production : https://neuroequilibre.vercel.app  
- Repo : https://github.com/Hamza-Alami/neuroequilibre  
- Supabase project id : `xwwjdbtijxqtwkicrteo`

---

## 2. Prérequis / Prerequisites

| Outil | Notes |
|--------|--------|
| **Node.js 22+** | Requis (`engines` dans `package.json`) |
| **Git** | Clone + push sur `main` |
| **Cursor** (ou VS Code) | Édition locale |
| Comptes | **GitHub** + **Supabase** (obligatoires). **Vercel** seulement si tu dois gérer le déploiement / domaines toi-même |

---

## 3. Accès — ce que Hamza doit t’inviter / Getting access

Demande à Hamza (propriétaire) de t’inviter **avant** de cloner. Il a besoin de ton :

1. **GitHub** — username ou e-mail (**obligatoire**)  
2. **Supabase** — e-mail du compte (**obligatoire** pour le SQL)  
3. **Vercel** — e-mail du compte (**optionnel** — voir ci-dessous)

Puis il t’invite à :

| Service | Quoi |
|---------|------|
| [GitHub — Hamza-Alami/neuroequilibre](https://github.com/Hamza-Alami/neuroequilibre) | Collaborateur **Write** ou **Admin** |
| [Supabase](https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo) | Projet `xwwjdbtijxqtwkicrteo` en **Developer** (SQL) ou **Owner** (réglages complets) |
| [Vercel](https://vercel.com/dashboard) | **Optionnel** : membre du projet seulement si le plan Vercel le permet (Pro) **ou** si le projet t’a été transféré |

**Vercel n’est pas obligatoire pour coder.** Si Hamza garde le déploiement : tu pushes sur `main` (ou tu ouvres une PR) → le site se met à jour via son projet Vercel. Sur plan **Hobby**, les invites d’équipe sont impossibles ; voir [`ACCESS_CHECKLIST.md`](./ACCESS_CHECKLIST.md) §2bis (Option A recommandée).

Hamza te partage aussi **en privé** (chat / 1Password, **jamais** dans git) les variables d’environnement (voir §5) et éventuellement un login admin, ou il crée un utilisateur pour toi.

Checklist propriétaire : [`docs/ACCESS_CHECKLIST.md`](./ACCESS_CHECKLIST.md).

### Cursor + GitHub — dépannage Cloud Project / worker

Messages typiques :

- *« Project's owner still can't access Hamza-Alami/neuroequilibre »*
- *« Cursor GitHub app isn't installed on that repo… Install or grant the app for that repo »*
- *« The worker still can't reach… »* / *« Cursor only lists GitHub repos you can push to »*

**Important :** l’accès GitHub **Write** (collaborateur) **ne suffit pas** pour *Project from GitHub* / Cloud Agent. Cursor clone via l’**app GitHub Cursor** installée sur le **compte propriétaire** du repo privé, puis vérifie aussi que l’utilisateur déclencheur a bien accès au repo. Docs : [GitHub integration](https://cursor.com/docs/integrations/github), [Cloud Agent security](https://cursor.com/docs/cloud-agent/security). App : [github.com/apps/cursor](https://github.com/apps/cursor).

#### A. Hamza (propriétaire du repo) — souvent **obligatoire** pour un repo privé

Sans ça, le Cloud Project de Fouad échoue même s’il a Write.

1. Ouvre [https://github.com/settings/installations](https://github.com/settings/installations) (ou **Settings → Applications → Installed GitHub Apps**).
2. Trouve **Cursor** → **Configure**.
3. **Repository access** : soit **All repositories**, soit **Only select repositories** et **ajoute** `neuroequilibre` (owner `Hamza-Alami`).
4. **Save**.
5. Si l’app **Cursor** n’apparaît pas du tout : installe-la depuis Cursor (**Settings → GitHub / Account → Connect**) ou directement [https://github.com/apps/cursor](https://github.com/apps/cursor), puis accorde le repo (All ou `neuroequilibre`).
6. Vérifie aussi que le collaborateur est bien invité en **Write** (ou Admin) et a **accepté** l’invite ([Collaborators](https://github.com/Hamza-Alami/neuroequilibre/settings/access)).

#### B. Fouad (collaborateur) — sur **son** compte GitHub / Cursor

1. **Accepter** l’invitation collaborateur ([notifications](https://github.com/notifications) / e-mail) — pending = aucun push.
2. Confirmer le repo : https://github.com/Hamza-Alami/neuroequilibre (clone + push OK).
3. Même parcours app : [https://github.com/settings/installations](https://github.com/settings/installations) → **Cursor** → Configure → préférer **All repositories** (ou sélectionner les repos où il collabore, dont `neuroequilibre` s’il apparaît).
4. Cursor → **Settings → GitHub / Account** → reconnecter / accepter toute auth pending.
5. Réessayer *Project from GitHub* **après** que Hamza a fait l’étape A.

#### C. Contournement recommandé (marche même si Cloud échoue)

1. `git clone https://github.com/Hamza-Alami/neuroequilibre.git` (HTTPS ou SSH).
2. Cursor → **File → Open Folder** → dossier local.
3. Agent **local** : OK. **Pas** besoin de Cloud Project / worker.
4. Déploiement : `git push` sur `main` → Vercel de Hamza (inchangé).

Détail propriétaire : [`ACCESS_CHECKLIST.md`](./ACCESS_CHECKLIST.md) §1bis.

---

## 4. Clone + setup local / Clone & local setup

```bash
git clone https://github.com/Hamza-Alami/neuroequilibre.git
cd neuroequilibre
npm install
cp .env.local.example .env.local
# Remplir .env.local avec les valeurs fournies par Hamza (voir §5)
npm run dev
```

Ouvre http://localhost:3000 — connecte-toi avec le compte créé pour toi (ou celui partagé).

### Créer un utilisateur (si tu as la clé `service_role`)

```bash
npm run create-user -- toi@exemple.ma "MotDePasseFort!" admin "Prenom Nom"
# rôle : admin | manager
```

Sinon : **Administration → Utilisateurs** (compte admin existant).

---

## 5. Variables d’environnement / Env vars (noms uniquement)

Fichier : `.env.local` (copié depuis `.env.local.example`).

| Variable | Où la trouver | Usage |
|----------|----------------|--------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | URL du projet |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | idem → clé `anon` / `public` | Client + serveur (RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | idem → clé `service_role` | **Serveur uniquement** (création d’utilisateurs, etc.) |

**Ne jamais** committer `.env.local`.  
**Ne jamais** préfixer `SUPABASE_SERVICE_ROLE_KEY` par `NEXT_PUBLIC_`.  
Sur Vercel : **Settings → Environment Variables** (mêmes noms) — déjà configuré en prod ; ne les réécrase pas sans raison.

Les **valeurs** viennent de Hamza ou du dashboard Supabase — **aucune clé réelle dans cette doc**.

---

## 6. Migrations SQL / Database migrations

Ordre d’application (base **vierge** uniquement) :

1. [`supabase/schema.sql`](../supabase/schema.sql)  
2. [`supabase/migrations/002_clients_packs_messages.sql`](../supabase/migrations/002_clients_packs_messages.sql)  
3. [`supabase/migrations/003_client_gender.sql`](../supabase/migrations/003_client_gender.sql)  
4. [`supabase/migrations/004_messages_i18n_receipts_invoices.sql`](../supabase/migrations/004_messages_i18n_receipts_invoices.sql)  

> **Production** : ces fichiers sont **déjà appliqués** sur le projet `xwwjdbtijxqtwkicrteo`. Ne les ré-exécute pas.

Nouvelles migrations → dossier `supabase/migrations/` (ex. `005_...sql`). Voir §8.

---

## 7. Structure de l’app / Project structure

```
src/
  app/
    login/                 # Connexion
    auth/signout/          # Déconnexion
    (app)/                 # Zone authentifiée
      page.tsx             # Accueil
      clients/             # Liste, fiche, édition, évaluation
      sessions/new/        # Réservation
      planning/            # Jour / semaine / mois
      packs/               # Packs clients
      messages/            # Envois guidés
      etats/               # Anniversaires, statuts, packs vendus
      admin/               # Boxes, horaires, KYC, users, messages, journal…
  components/              # UI (booking, client, planning, admin…)
  lib/
    db/                    # Accès données (clients, sessions, packs, invoices…)
    supabase/              # client, server, admin (service_role), config
    messaging.ts           # Templates + ouverture wa.me / mailto
    pdf/                   # Reçus, factures, rapports
    types.ts
supabase/
  schema.sql
  migrations/              # 002, 003, 004, puis 005+
scripts/
  create-user.mjs
```

Scripts npm utiles : `npm run dev` · `npm run build` · `npm run lint` · `npm run create-user`.

---

## 8. Ajouter une migration en toute sécurité / Safe DB migration

1. Écrire le SQL dans `supabase/migrations/00N_description.sql`.  
2. Tester localement si tu as une base de démo ; sinon relire le SQL avec soin.  
3. **Dans Supabase** → SQL Editor → coller et exécuter **une seule fois** sur le projet partagé.  
4. **Ensuite** commit + push du fichier SQL (et du code app qui en dépend).  

Ordre important : **SQL appliqué en prod d’abord**, puis code déployé — sinon l’app peut planter en attendant la colonne / table.

Les règles métier critiques (réservation, trop-perçu, etc.) vivent souvent en **triggers PostgreSQL** : ne les contourne pas côté front.

---

## 9. Déploiement / Deploy

- Branche de prod : **`main`**.  
- Push (ou merge) sur `main` → **Vercel** rebuild + deploy automatique sur le projet existant.  
- URL : https://neuroequilibre.vercel.app  
- Dashboard Vercel : projet lié au repo GitHub `Hamza-Alami/neuroequilibre` (même projet que la prod).  

**Accès dashboard Vercel** : utile pour env vars / domaines / redeploys manuels, mais **pas requis** si quelqu’un d’autre (ex. Hamza) possède déjà le projet et que tes pushes Git déclenchent le deploy.  
Sur **Hobby**, Vercel ne collabore pas sur les repos privés : si ton push ne déploie pas, Hamza merge / redeploy. Pas de second projet Vercel à créer.

---

## 10. Rôles, messages, reçus / Roles, messaging, receipts

**Rôles**

- `admin` — configuration, utilisateurs, journal, paramètres.  
- `manager` — clients, séances, planning, messages, packs (pas toute l’admin).

**Messages**

- Pas d’API WhatsApp / e-mail : l’app ouvre **wa.me** ou **mailto** avec le texte prêt (`src/lib/messaging.ts`).  
- Modèles FR / AR / EN ; `{genre}` → Monsieur / Madame.  
- Envois journalisés.

**Reçus & factures**

- Règlement → numéro de reçu (`R-AAAA-####`) + PDF.  
- Facture sur demande (`F-AAAA-####`) ; une facture émise n’est plus modifiable (annulation admin + motif).  
- Mentions légales du centre dans les paramètres.

---

## 11. Sécurité / Security

- Ne **jamais** committer `.env.local` ni coller des clés dans le chat public / issues.  
- `SUPABASE_SERVICE_ROLE_KEY` : **serveur uniquement** (`src/lib/supabase/admin.ts` + `create-user`).  
- Auth : si « Allow new users to sign up » est encore ouvert → **désactiver** (Authentication → Providers → Email) ; les comptes se créent via admin / script.  
- Ne pas exposer de secrets dans les PR ni dans les captures d’écran.

---

## 12. Liens utiles / Useful links

| | |
|--|--|
| GitHub | https://github.com/Hamza-Alami/neuroequilibre |
| Prod | https://neuroequilibre.vercel.app |
| Supabase | https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo |
| Vercel | https://vercel.com/dashboard (projet **neuroequilibre** / domaine `neuroequilibre.vercel.app`) |
| Accès propriétaire | [`ACCESS_CHECKLIST.md`](./ACCESS_CHECKLIST.md) |

---

## Quick start (checklist ami / friend’s checklist)

Si le clone + `npm install` sont déjà faits (ex. `C:\Users\Fouad\neuroequilibre`) : suis plutôt [`FRIEND_SETUP.md`](./FRIEND_SETUP.md).

1. Envoyer à Hamza : username / e-mail **GitHub** + e-mail **Supabase** (Vercel seulement si tu dois gérer le deploy).  
2. Accepter les invitations GitHub + Supabase (et Vercel si proposée).  
3. Recevoir `.env.local` (valeurs) en privé.  
4. `git clone` → `npm install` → `.env.local` → `npm run dev`.  
5. Ouvrir le dossier local dans Cursor (**File → Open Folder**) — plus simple que « Project from GitHub » si l’app Cursor ne voit pas le repo.  
6. Push / PR sur `main` pour déployer (Hamza peut redeployer si Hobby bloque).  
7. Pour du SQL : migration dans `supabase/migrations/` → exécuter dans SQL Editor → push code.
