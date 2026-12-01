import { getSupabase } from '@/lib/supabase/client';
import type { Charge, ChargeInput, ChargePaymentMethod } from '@/lib/types';
import { unwrap } from './errors';

export const CHARGE_PAYMENT_METHODS: Record<ChargePaymentMethod, string> = {
  caisse: 'Caisse',
  carte_bancaire: 'Carte bancaire',
  application_bancaire: 'Application bancaire',
};

export const CHARGE_PAYMENT_METHOD_LIST: {
  value: ChargePaymentMethod;
  label: string;
  description: string;
}[] = [
  { value: 'caisse', label: 'Caisse', description: 'Espèces / caisse du centre' },
  { value: 'carte_bancaire', label: 'Carte bancaire', description: 'Paiement par carte' },
  { value: 'application_bancaire', label: 'Application bancaire', description: 'Virement / paiement mobile' },
];

export const CHARGE_CATEGORY_SUGGESTIONS = [
  'Loyer',
  'Fournitures',
  'Électricité & eau',
  'Internet & téléphone',
  'Salaires & prestataires',
  'Entretien & ménage',
  'Matériel',
  'Communication & marketing',
  'Frais bancaires',
  'Transport',
  'Autre',
] as const;

function num(v: unknown) {
  return v === null || v === undefined ? 0 : Number(v);
}

function toCharge(row: Record<string, unknown>): Charge {
  return { ...(row as unknown as Charge), amount: num(row.amount) };
}

function sanitizeInput(input: ChargeInput) {
  return {
    spent_on: input.spent_on,
    label: input.label.trim(),
    amount: input.amount,
    payment_method: input.payment_method,
    category: input.category?.trim() || null,
    reference: input.reference?.trim() || null,
    notes: input.notes?.trim() || null,
  };
}

export async function listChargesBetween(from: string, to: string): Promise<Charge[]> {
  const res = await getSupabase()
    .from('charges')
    .select('*')
    .gte('spent_on', from)
    .lte('spent_on', to)
    .order('spent_on', { ascending: false })
    .order('created_at', { ascending: false });
  return (unwrap(res, 'charges') as Record<string, unknown>[]).map(toCharge);
}

export async function createCharge(input: ChargeInput): Promise<Charge> {
  const res = await getSupabase()
    .from('charges')
    .insert(sanitizeInput(input))
    .select('*')
    .single();
  return toCharge(unwrap(res, 'charges') as Record<string, unknown>);
}

export async function updateCharge(id: string, input: ChargeInput): Promise<Charge> {
  const res = await getSupabase()
    .from('charges')
    .update(sanitizeInput(input))
    .eq('id', id)
    .select('*')
    .single();
  return toCharge(unwrap(res, 'charges') as Record<string, unknown>);
}

export async function deleteCharge(id: string): Promise<void> {
  const res = await getSupabase().from('charges').delete().eq('id', id).select('id');
  const rows = unwrap(res, 'charges') as { id: string }[];
  if (!rows.length) {
    throw new Error('Impossible de supprimer cette charge.');
  }
}
