# Guide de mise en œuvre — Migration `009_activities_practitioners.sql`

Cette migration ajoute les activités, l’accompagnement personnel, les intervenants, les rémunérations, les règlements, les encaissements hors pack et les comptes rendus confidentiels.

> **Ne pas exécuter en production sans l’accord explicite de Fouad.**  
> Décisions figées : **D1-A** (couverture FIFO d’un pack partiellement réglé) · **D2-A** (tarif de séance individuelle saisi sur le rendez-vous, encaissement dédié).

## Résumé SQL

Fichier : `supabase/migrations/009_activities_practitioners.sql`

| Élément | Rôle |
| --- | --- |
| `activities` / `activity_subtypes` | Neurofeedback + Accompagnement personnel (Psychologie, Psychothérapie, Coaching, Art-thérapie, Autre) |
| Colonnes `sessions` | `activity_id`, `subtype_id`, `practitioner_id`, `client_price` |
| Rattachement | Toutes les consultations et séances existantes → Neurofeedback |
| `practitioners` et tables liées | Fiches, périmètre, tarifs, documents, banque |
| `appointment_payments` | Encaissements consultations et séances hors pack, reçus série R- |
| `session_compensations` | Rémunération figée ; un changement de barème ne réécrit pas un règlement |
| `practitioner_settlements` | Sorties distinctes ; `unique(session_id)` anti double règlement |
| `confidential_reports` | Admin uniquement, contenu non journalisé |
| Buckets privés | `practitioner-documents`, `confidential-reports` |

Numérotation et évaluations : seules les séances Neurofeedback restent numérotées. Les packs continuent de consommer toutes les séances non annulées, toutes activités confondues.

## Étapes

1. Sauvegarde de la base cible.
2. Tester d’abord sur un projet Supabase de staging si possible.
3. SQL Editor → coller `009_activities_practitioners.sql` → Run. Une seule fois, après la 008.
4. Vérifier :

```sql
select code, name from public.activities order by sort_order;
select count(*) from public.sessions where activity_id is null;
select id, public from storage.buckets where id in ('practitioner-documents', 'confidential-reports');
```

5. Lancer l’application seulement après la migration : le planning lit `activity_id`.

Ne pas déployer sur Vercel avant validation locale.
