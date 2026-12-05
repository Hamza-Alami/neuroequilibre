-- =============================================================================
-- NeuroÉquilibre — Migration 007 : date de naissance facultative
-- À exécuter une seule fois dans Supabase → SQL Editor, APRÈS la migration 006,
-- et UNIQUEMENT avec l’accord explicite de Fouad avant toute base de production.
--
-- Effet : date_of_birth devient nullable (NULL = non renseignée).
-- Les clients sans date n’apparaissent pas dans l’onglet Anniversaires (filtre app).
-- Idempotente : peut être relancée sans erreur.
-- =============================================================================

alter table public.clients
  alter column date_of_birth drop not null;

notify pgrst, 'reload schema';
