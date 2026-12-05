# Guide de mise en œuvre — Migration `007_optional_date_of_birth.sql`

Cette migration rend la colonne `clients.date_of_birth` **facultative** (`NULL` autorisé).

> **Ne pas exécuter en production sans l’accord explicite de Fouad.**  
> Le code applicatif qui accepte une date vide envoie `NULL` ; sans cette migration, l’insert échoue sur la contrainte `NOT NULL`.

## Résumé SQL

Fichier : `supabase/migrations/007_optional_date_of_birth.sql`

```sql
alter table public.clients
  alter column date_of_birth drop not null;

notify pgrst, 'reload schema';
```

- **Additive / réversible côté schéma** : seules les nouvelles lignes (ou mises à jour) peuvent avoir `NULL`.
- **Données existantes** : inchangées (les dates déjà renseignées restent).
- **Idempotente** : relancer le script ne casse pas si la colonne est déjà nullable.

## Étapes recommandées

1. Sauvegarde / dump de la base cible (comme pour la migration 006).
2. Optionnel : tester d’abord sur un projet Supabase de staging.
3. Ouvrir **SQL Editor** → coller le contenu de `007_optional_date_of_birth.sql` → **Run**.
4. Vérifier :

```sql
select
  is_nullable as date_of_birth_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'clients'
  and column_name = 'date_of_birth';
```

Résultat attendu : `YES`.

5. Déployer ensuite la version de l’app qui accepte la date facultative (après accord prod).

## Comportement applicatif après migration

| Action | Comportement |
| --- | --- |
| Création / édition sans date | `date_of_birth = NULL` |
| Création / édition avec date | contrôles inchangés (pas dans le futur, format `yyyy-MM-dd`) |
| Onglet **Anniversaires** (+ widget dashboard) | seuls les clients **avec** une date valide |
| Liste / fiche client | âge et date masqués si absents |
