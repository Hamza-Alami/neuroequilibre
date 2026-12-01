# Checklist d’accès — pour Hamza (propriétaire)

Actions **à faire toi-même** pour donner un accès complet à un ami (GitHub + Vercel + Supabase + travail local / Cursor).  
Tu as besoin de ses **e-mails / username** avant d’inviter.

---

## 0. Demander à l’ami (avant tout)

Récupère et note :

- [ ] **GitHub** — username **ou** e-mail du compte GitHub  
- [ ] **Vercel** — e-mail du compte Vercel  
- [ ] **Supabase** — e-mail du compte Supabase  

Sans ça, les invitations ne peuvent pas être envoyées.

---

## 1. GitHub — collaborateur sur le repo

1. Ouvre : [https://github.com/Hamza-Alami/neuroequilibre/settings/access](https://github.com/Hamza-Alami/neuroequilibre/settings/access)  
   (ou **Settings → Collaborators and teams → Add people**)
2. Invite avec le username / e-mail GitHub de l’ami.
3. Rôle recommandé : **Write** (push sur `main`) ou **Admin** s’il doit gérer les settings du repo.
4. L’ami doit **accepter** l’invitation (e-mail GitHub).

- [ ] Invitation GitHub envoyée  
- [ ] Invitation acceptée  

Repo : https://github.com/Hamza-Alami/neuroequilibre

---

## 1bis. Cursor Cloud Project — app GitHub (owner + collaborateur)

Messages typiques : *« Project's owner still can't access Hamza-Alami/neuroequilibre »* · *« Cursor GitHub app isn't installed on that repo »* · *« The worker still can't reach… »*

**Write collaborateur ≠ Cloud Project.** Pour un repo **privé**, Cursor clone via l’**app GitHub Cursor** sur le compte **propriétaire** ; le collaborateur doit aussi autoriser l’app de son côté. App : [github.com/apps/cursor](https://github.com/apps/cursor).

### A. Toi (Hamza — propriétaire) — souvent bloquant

- [ ] Collaborateur invité en **Write** / **Admin** (§1) et invite **acceptée**  
- [ ] [github.com/settings/installations](https://github.com/settings/installations) → **Cursor** → **Configure**  
- [ ] Repository access : **All repositories** **ou** **Only select** + ajouter `neuroequilibre` → **Save**  
- [ ] Si Cursor n’est pas installé : Cursor Settings → GitHub connect, ou [github.com/apps/cursor](https://github.com/apps/cursor), puis accorder le repo  

Ce repo est sous le compte perso **Hamza-Alami** (pas une org).

### B. Ami (collaborateur)

- [ ] Accepter l’invite ([notifications](https://github.com/notifications) / e-mail)  
- [ ] Confirmer clone + push sur https://github.com/Hamza-Alami/neuroequilibre  
- [ ] Sur **son** compte : [installations](https://github.com/settings/installations) → **Cursor** → préférer **All repositories** (ou repos collaborés)  
- [ ] Cursor → **Settings → GitHub / Account** → reconnecter ; accepter auth pending  
- [ ] Réessayer *Project from GitHub* **après** l’étape A côté Hamza  

### C. Contournement (fortement recommandé)

- [ ] `git clone` → Cursor **File → Open Folder** — Agent local OK sans Cloud Project  
- [ ] `git push` sur `main` → deploy Vercel de Hamza (inchangé)  

Voir aussi [`ONBOARDING.md`](./ONBOARDING.md) §3 (Cursor + GitHub).

---

## 2. Vercel — accès déploiement (si plan Pro)

> Sur **Hobby**, Vercel **ne permet pas** d’inviter des membres d’équipe.  
> Si tu ne peux pas inviter → saute cette section et vois **§2bis** ci-dessous.

1. Ouvre le [dashboard Vercel](https://vercel.com/dashboard).  
2. Projet lié à **neuroequilibre** / domaine [neuroequilibre.vercel.app](https://neuroequilibre.vercel.app).  
3. Invite l’ami :
   - **Team** : Settings → Members → Invite (rôle **Member** / **Developer** avec droit de déployer), **ou**
   - **Projet** : Project Settings → Team / Members selon ton plan, avec accès deploy.
4. Il utilise le **même** projet (pas un nouveau) : push `main` → redeploy auto.

- [ ] Invitation Vercel envoyée  
- [ ] L’ami voit le projet et les déploiements  

---

## 2bis. Si tu ne peux pas inviter sur Vercel (plan Hobby)

**Constat** : le plan **Hobby** n’autorise pas les invitations d’équipe (collaboration = **Pro** / Enterprise). Ce n’est pas un bug de ton côté.

### Option A — la plus simple pour coder (recommandée)

L’ami n’a **pas besoin** de Vercel au quotidien. Tu gardes le projet Vercel.

1. Invite-le sur **GitHub** en **Write** (§1) et sur **Supabase** (§3).  
2. Partage les env vars en privé (§4).  
3. Il clone, code localement, pousse sur `main` (ou ouvre une PR que tu merges).

**Déploiement** : le projet reste chez toi ; un push sur `main` continue de déclencher Vercel **si** le commit est bien pris en charge (voir caveat).

**Caveat Hobby + repo privé** : Vercel n’autorise les déploiements Git que pour le **propriétaire** du compte Hobby. Si le push de l’ami ne déploie pas :

- tu merges sa PR / tu pushes toi-même, **ou**  
- tu cliques **Redeploy** sur le dernier déploiement dans le dashboard Vercel.

L’URL de prod reste la même. L’ami code sans toucher à Vercel.

- [ ] GitHub Write + Supabase faits  
- [ ] Env vars partagées  
- [ ] Test : un push / merge sur `main` → site à jour (redeploy manuel si besoin)

### Option B — transférer le projet Vercel vers le compte de l’ami

Utile seulement si **l’ami** doit gérer domaines, env vars Vercel, ou les déploiements lui-même.

**Important** : le bouton *Transfer Project* du dashboard ne liste que les équipes **dont tu es déjà membre**. Entre deux comptes Hobby distincts, ce flux UI ne marche en général **pas** (pas d’invitation Hobby). Deux chemins :

#### B1 — Transfer UI (si l’ami a une équipe Pro et t’y a invité)

1. L’ami t’invite sur **son** équipe Vercel Pro ; tu acceptes.  
2. Chez toi : projet **neuroequilibre** → **Settings** → **General** → bas de page → **Transfer Project** / **Transfer**.  
3. Choisis l’équipe de l’ami → vérifie domaines, alias, env vars listés → **Transfer**.  
4. Attends la fin (quelques secondes à quelques minutes) ; e-mails de confirmation.

#### B2 — Transfert vers un autre compte Hobby (claim / transfer-request)

1. Crée une **transfer request** (API Vercel `POST /projects/{idOrName}/transfer-request`, ou flux « Claim Deployments » documenté par Vercel).  
2. Tu obtiens un `code` (valide **24 h**) et une URL du type :  
   `https://vercel.com/claim-deployment?code=…`  
3. Envoie cette URL **en privé** à l’ami (quiconque l’ouvre peut prendre le projet).  
4. L’ami se connecte à **son** Vercel → choisit son équipe Hobby → **Transfer** / **Accept**.

**Après le transfert (B1 ou B2) — à faire côté ami :**

- Vérifier **Settings → Environment Variables** (elles partent en général avec le projet).  
- Vérifier **Domains** (domaine custom / alias).  
- **Git** : reconnecter le repo GitHub sous *son* compte si l’intégration est cassée (Settings → Git).  
- Faire un **Redeploy** de test.

**Caveats :**

- Tu **perds** le contrôle des déploiements tant qu’il ne te ré-invite pas (nécessite Pro de son côté).  
- Domaines + env vars projet **suivent** en général le transfert ; les **intégrations** (hors Git) doivent souvent être **rebranchées**.  
- URL custom / domaine déjà lié au projet : reste en principe la même.  
- URL `*.vercel.app` : peut **changer** de namespace / slug selon le nouveau propriétaire — **vérifier** après transfert.  
- Doc officielle : [Transferring a project](https://vercel.com/docs/projects/transferring-projects) · [Claim Deployments](https://vercel.com/docs/deployments/claim-deployments).

- [ ] Transfert initié  
- [ ] Ami a accepté / claim  
- [ ] Env + domaines + Git OK chez lui  
- [ ] Redeploy de test OK  

### Option C — passer en Pro pour inviter

Upgrade Vercel **Pro** (essai possible) → **Settings → Members → Invite**.  
Utile si vous voulez tous les deux le dashboard Vercel sans changer de propriétaire. Coût : sièges payants (~$20 / membre / mois hors trial).

- [ ] Upgrade Pro (si choisi)  
- [ ] Invitation Members envoyée  

---

## 3. Supabase — accès SQL / projet

Projet id : **`xwwjdbtijxqtwkicrteo`**

1. Ouvre : [https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo/settings/general](https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo/settings/general)  
2. **Project Settings → Team** (ou Organization → Members) → Invite.  
3. Rôle :
   - **Developer** — suffit pour éditer / exécuter du SQL, tables, etc.  
   - **Owner** — seulement s’il doit aussi gérer facturation / secrets / suppression de projet.
4. L’ami accepte l’e-mail Supabase.

- [ ] Invitation Supabase envoyée  
- [ ] Invitation acceptée  

Dashboard : https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo

---

## 4. Partager en privé (jamais dans git / issues / commits)

Envoie **par canal privé** (WhatsApp, Signal, 1Password, etc.) :

| À partager | Source |
|------------|--------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | idem (`anon` / `public`) |
| `SUPABASE_SERVICE_ROLE_KEY` | idem (`service_role`) — **sensible** |

Option login app :

- [ ] Créer un compte pour lui (`npm run create-user` ou **Admin → Utilisateurs**), **ou**  
- [ ] Lui donner un login admin existant (mot de passe à part, pas dans le repo)

Rappeler : copier `.env.local.example` → `.env.local` et coller ces valeurs. Voir [`ONBOARDING.md`](./ONBOARDING.md).

- [ ] Env vars envoyées en privé  
- [ ] Compte app créé / identifiants communiqués  

---

## 5. Rappels sécurité

- [ ] Ne pas coller de clés dans le README, les PR, ou le chat public  
- [ ] Vérifier Auth → Email : **« Allow new users to sign up »** désactivé  
- [ ] L’URL de prod reste la même : https://neuroequilibre.vercel.app  

---

## Après les invites

Envoie-lui le setup court + la checklist privée :

- https://github.com/Hamza-Alami/neuroequilibre/blob/main/docs/FRIEND_SETUP.md  
- https://github.com/Hamza-Alami/neuroequilibre/blob/main/docs/ONBOARDING.md  
- Checklist « quoi coller en privé » : [`WHAT_TO_SEND.md`](./WHAT_TO_SEND.md)
