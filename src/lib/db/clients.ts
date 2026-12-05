import { getSupabase } from '@/lib/supabase/client';
import { todayKey } from '@/lib/time';
import type { Client, ClientInput } from '@/lib/types';
import { unwrap } from './errors';

/** Vide → NULL ; date future refusée (même règle que le formulaire). */
function normalizeDateOfBirth(value: string | null | undefined): string | null {
  const trimmed = value?.trim() || null;
  if (!trimmed) return null;
  if (trimmed > todayKey()) {
    throw new Error('La date de naissance ne peut pas être dans le futur.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error('Date de naissance invalide.');
  }
  return trimmed;
}

function withNormalizedDob<T extends Partial<ClientInput>>(input: T): T {
  if (!('date_of_birth' in input)) return input;
  return { ...input, date_of_birth: normalizeDateOfBirth(input.date_of_birth) };
}

export async function listClients(): Promise<Client[]> {
  const res = await getSupabase()
    .from('clients')
    .select('*')
    .order('last_name')
    .order('first_name');
  return unwrap(res) as Client[];
}

export interface ClientWithStats extends Client {
  sessions: {
    id: string;
    starts_at: string;
    status: string;
    appointment_type: string;
    consultation_status: string | null;
  }[];
}

export async function listClientsWithStats(): Promise<ClientWithStats[]> {
  const res = await getSupabase()
    .from('clients')
    .select('*, sessions(id, starts_at, status, appointment_type, consultation_status)')
    .order('last_name')
    .order('first_name');
  return unwrap(res) as ClientWithStats[];
}

export async function getClient(id: string): Promise<Client | null> {
  const res = await getSupabase().from('clients').select('*').eq('id', id).maybeSingle();
  return unwrap(res) as Client | null;
}

export async function createClient(input: ClientInput): Promise<Client> {
  const payload = withNormalizedDob(input);
  const res = await getSupabase().from('clients').insert(payload).select('*').single();
  return unwrap(res) as Client;
}

export async function updateClient(id: string, input: Partial<ClientInput>): Promise<Client> {
  const payload = withNormalizedDob(input);
  const res = await getSupabase().from('clients').update(payload).eq('id', id).select('*').single();
  return unwrap(res) as Client;
}

export async function deleteClient(id: string) {
  const res = await getSupabase().from('clients').delete().eq('id', id).select('id');
  const rows = unwrap(res) as { id: string }[];
  if (rows.length === 0) {
    throw new Error('Suppression refusée : seul l\u2019administrateur peut supprimer un client.');
  }
}
