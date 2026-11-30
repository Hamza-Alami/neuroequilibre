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

## 2. Vercel — accès déploiement

1. Ouvre le [dashboard Vercel](https://vercel.com/dashboard).  
2. Projet lié à **neuroequilibre** / domaine [neuroequilibre.vercel.app](https://neuroequilibre.vercel.app).  
3. Invite l’ami :
   - **Team** : Settings → Members → Invite (rôle **Member** / **Developer** avec droit de déployer), **ou**
   - **Projet** : Project Settings → Team / Members selon ton plan, avec accès deploy.
4. Il utilise le **même** projet (pas un nouveau) : push `main` → redeploy auto.

- [ ] Invitation Vercel envoyée  
- [ ] L’ami voit le projet et les déploiements  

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

Envoie-lui le lien du guide :  
https://github.com/Hamza-Alami/neuroequilibre/blob/main/docs/ONBOARDING.md
