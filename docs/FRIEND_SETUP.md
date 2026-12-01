# Setup ami — Fouad (Windows + Cursor)

Guide **court** pour coder NeuroÉquilibre en local.  
Détails complets : [`ONBOARDING.md`](./ONBOARDING.md).

---

## Déjà fait chez toi — tu peux sauter le clone

Chez toi :

- Dossier : `C:\Users\Fouad\neuroequilibre`
- `npm install` déjà fait
- Node 24 OK
- GitHub : `fouadberrada-code` (collaborateur **Write**)
- Accès dashboard Supabase OK

→ **Ne reclône pas.** Ouvre ce dossier et continue ci‑dessous.

---

## 1. Ouvrir le projet dans Cursor (local uniquement)

**N’utilise pas** *Project from GitHub* / Cloud Project (ça échoue souvent → dossier vide). Ignore ce flux.

1. Lance **Cursor**.
2. **File → Open Folder…**
3. Choisis : `C:\Users\Fouad\neuroequilibre`
4. Travaille avec l’agent **local** sur ce dossier.

---

## 2. Fichier `.env.local` (valeurs en privé)

Dans un terminal Cursor (PowerShell), depuis le dossier du projet :

```powershell
cd C:\Users\Fouad\neuroequilibre
copy .env.local.example .env.local
```

Ouvre `.env.local` et remplace les placeholders par les **3 valeurs** que Hamza t’envoie en privé :

| Nom de la variable | Valeur |
|--------------------|--------|
| `NEXT_PUBLIC_SUPABASE_URL` | ← Hamza te les envoie en privé |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ← Hamza te les envoie en privé |
| `SUPABASE_SERVICE_ROLE_KEY` | ← Hamza te les envoie en privé |

**Ne committe jamais** `.env.local`.  
**Ne colle jamais** ces clés dans un issue / PR / chat public.

---

## 3. Lancer l’app + se connecter

```powershell
npm run dev
```

Ouvre http://localhost:3000  
Login = e-mail + mot de passe que Hamza t’envoie (compte dédié recommandé).

---

## 4. Workflow quotidien

Branche optionnelle (`git checkout -b mon-fix`) — ou travaille directement sur `main` si vous êtes d’accord.

```powershell
# 1. Éditer le code dans Cursor
# 2. Vérifier
git status
git diff

# 3. Commit
git add .
git commit -m "Description courte du changement"

# 4. Push → déploiement auto (Vercel chez Hamza)
git push origin main
```

Site live : https://neuroequilibre.vercel.app  
Tu n’as **pas** besoin d’accès Vercel.

---

## 5. Migrations SQL (règle importante)

Ordre **toujours** :

1. Écrire le SQL dans `supabase/migrations/00N_description.sql`
2. L’exécuter **une fois** dans Supabase → **SQL Editor** (projet partagé)
3. **Ensuite** commit + `git push`

SQL en prod **avant** le code, sinon l’app peut planter.

Les migrations `schema` / `002`–`004` sont **déjà** appliquées — ne les ré-exécute pas.

---

## 6. Ne pas committer ça

| Fichier | Action |
|---------|--------|
| `.env.local` | **Jamais** dans git |
| `package-lock.json` réécrit par hasard | Annuler si tu n’as pas changé les deps |

Si `npm` a réécrit le lockfile sans raison :

```powershell
git checkout -- package-lock.json
```

Vérifie avant de committer :

```powershell
git status
```

---

## 7. Plus d’infos

- Guide complet : [`ONBOARDING.md`](./ONBOARDING.md)
- Repo : https://github.com/Hamza-Alami/neuroequilibre
- Prod : https://neuroequilibre.vercel.app
- Supabase : https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo

---

## Dépannage rapide

| Problème | Solution |
|----------|----------|
| *Project from GitHub* vide / erreur Cursor Cloud | **Ignore.** Utilise **File → Open Folder** sur `C:\Users\Fouad\neuroequilibre` |
| Login impossible | Vérifie `.env.local` + identifiants envoyés par Hamza |
| Push refusé | Accepte l’invite GitHub Write ; vérifie que tu es sur le bon remote |
| Site live pas à jour après push | Attends 1–2 min ; sinon Hamza redeploy depuis Vercel (plan Hobby) |
