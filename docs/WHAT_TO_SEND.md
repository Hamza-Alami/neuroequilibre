# À envoyer à Fouad (privé) — checklist Hamza

Liste courte. Envoie **par chat / gestionnaire de mots de passe**, jamais dans git ni dans une issue GitHub.

---

## 1. Les 3 valeurs d’environnement

Noms + valeurs. Copie depuis **ton** `.env.local`, ou Supabase → **Settings → API** :

- [ ] `NEXT_PUBLIC_SUPABASE_URL`
- [ ] `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- [ ] `SUPABASE_SERVICE_ROLE_KEY` (sensible — serveur uniquement)

Il les colle dans `C:\Users\Fouad\neuroequilibre\.env.local` (voir [`FRIEND_SETUP.md`](./FRIEND_SETUP.md)).

---

## 2. Login app (e-mail + mot de passe)

**Recommandé** : créer un compte dédié (manager ou admin), ne pas partager ton mot de passe perso.

```bash
npm run create-user -- fouad@exemple.ma "MotDePasseFort!" manager "Fouad Berrada"
```

(ou rôle `admin` si besoin)

- [ ] Compte créé  
- [ ] E-mail + mot de passe envoyés en privé  

---

## 3. Liens à forwarder

- [ ] Repo : https://github.com/Hamza-Alami/neuroequilibre  
- [ ] Setup ami (court) : https://github.com/Hamza-Alami/neuroequilibre/blob/main/docs/FRIEND_SETUP.md  
- [ ] Onboarding (détail) : https://github.com/Hamza-Alami/neuroequilibre/blob/main/docs/ONBOARDING.md  
- [ ] Live : https://neuroequilibre.vercel.app  
- [ ] Supabase : https://supabase.com/dashboard/project/xwwjdbtijxqtwkicrteo  

---

## Rappels

- Ne **jamais** committer les clés ni `.env.local`
- Ne **jamais** coller de secrets dans une issue / PR / commentaire GitHub
- Vercel reste chez toi ; un push sur `main` déploie
