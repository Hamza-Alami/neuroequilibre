import { getSupabase } from '@/lib/supabase/client';
import type { AuditEntry } from '@/lib/types';
import { unwrap } from './errors';

export async function listAudit(params: { entity?: string; limit?: number; before?: number } = {}) {
  let q = getSupabase()
    .from('audit_log')
    .select('*')
    .order('id', { ascending: false })
    .limit(params.limit ?? 100);
  if (params.entity) q = q.eq('entity', params.entity);
  if (params.before) q = q.lt('id', params.before);
  return unwrap(await q) as AuditEntry[];
}

export const ENTITY_LABELS: Record<string, string> = {
  clients: 'Client',
  sessions: 'Séance',
  boxes: 'Box',
  box_blocks: 'Blocage',
  questionnaire_themes: 'Thème d\u2019évaluation',
  questionnaire_difficulties: 'Sous-thème d\u2019évaluation',
  kyc_sections: 'Section KYC',
  kyc_fields: 'Champ KYC',
  acquisition_sources: 'Origine client',
  client_status_changes: 'Statut client',
  packs: 'Pack',
  client_packs: 'Pack client',
  pack_payments: 'Règlement',
  pack_payment_edits: 'Modification de règlement',
  pack_waivers: 'Renonciation',
  pack_session_transfers: 'Transfert de séances',
  cash_transfers: 'Transfert de trésorerie',
  invoices: 'Facture',
  charges: 'Charge',
  message_templates: 'Modèle de message',
  centre_settings: 'Paramètres',
  assessments: 'Évaluation',
  users: 'Utilisateur',
  legacy: 'Import',
};

export const ACTION_LABELS: Record<string, string> = {
  create: 'Création',
  update: 'Modification',
  delete: 'Suppression',
  cancel: 'Annulation',
  no_show: 'Consultation non honorée',
  complete: 'Réalisée',
  convert: 'Conversion en séance',
  restore: 'Réactivation',
  import: 'Import',
  deactivate: 'Désactivation',
  activate: 'Réactivation',
  password: 'Mot de passe',
  role: 'Changement de rôle',
  abandon: 'Abandon',
  waive: 'Renonciation',
  transfer: 'Transfert',
};
