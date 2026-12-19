import { getSupabase } from '@/lib/supabase/client';
import type {
  CompensationRow,
  Practitioner,
  PractitionerDocument,
  PractitionerRate,
  PractitionerScope,
  PractitionerSettlement,
  SettlementMethod,
} from '@/lib/types';
import { unwrap } from './errors';

function num(v: unknown) {
  return v === null || v === undefined ? 0 : Number(v);
}

export async function listPractitioners({ includeInactive = false } = {}): Promise<Practitioner[]> {
  let q = getSupabase().from('practitioner_directory').select('*').order('last_name').order('first_name');
  if (!includeInactive) q = q.eq('is_active', true);
  return unwrap(await q, 'activities') as Practitioner[];
}

const PRACTITIONER_COLUMNS =
  'id, gender, last_name, first_name, phone, email, address, profession, specialties, qualifications, availability, started_on, ended_on, is_active, created_at, updated_at';

export async function getPractitioner(id: string, { withAdminNotes = false } = {}): Promise<Practitioner | null> {
  const res = await getSupabase().from('practitioners').select(PRACTITIONER_COLUMNS).eq('id', id).maybeSingle();
  const row = unwrap(res, 'activities') as Practitioner | null;
  if (!row || !withAdminNotes) return row;
  const notes = await getSupabase().rpc('practitioner_admin_notes', { p_id: id });
  return { ...row, admin_notes: (unwrap(notes, 'activities') as string | null) ?? null };
}

export type PractitionerInput = Omit<Practitioner, 'id' | 'created_at' | 'admin_notes'> & { admin_notes?: string | null };

export async function createPractitioner(input: Partial<PractitionerInput> & Pick<Practitioner, 'first_name' | 'last_name'>) {
  const res = await getSupabase().from('practitioners').insert(input).select('id').single();
  return (unwrap(res, 'activities') as { id: string }).id;
}

export async function updatePractitioner(id: string, patch: Partial<PractitionerInput>) {
  unwrap(await getSupabase().from('practitioners').update(patch).eq('id', id), 'activities');
}

export async function listScopes(practitionerId: string): Promise<PractitionerScope[]> {
  return unwrap(
    await getSupabase().from('practitioner_scopes').select('*').eq('practitioner_id', practitionerId),
    'activities'
  ) as PractitionerScope[];
}

export async function replaceScopes(practitionerId: string, scopes: { activity_id: string; subtype_id: string | null }[]) {
  unwrap(await getSupabase().from('practitioner_scopes').delete().eq('practitioner_id', practitionerId), 'activities');
  if (!scopes.length) return;
  unwrap(
    await getSupabase().from('practitioner_scopes').insert(scopes.map((s) => ({ ...s, practitioner_id: practitionerId }))),
    'activities'
  );
}

export async function listRates(practitionerId: string): Promise<PractitionerRate[]> {
  const rows = unwrap(
    await getSupabase().from('practitioner_rates').select('*').eq('practitioner_id', practitionerId),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map((r) => ({ ...(r as unknown as PractitionerRate), value: num(r.value) }));
}

export async function upsertRate(rate: Omit<PractitionerRate, 'id'>) {
  unwrap(
    await getSupabase().from('practitioner_rates').upsert(
      { ...rate, updated_at: new Date().toISOString() },
      { onConflict: 'practitioner_id,prestation_kind' }
    ),
    'activities'
  );
}

export async function getBank(practitionerId: string) {
  const res = await getSupabase().from('practitioner_bank_details').select('*').eq('practitioner_id', practitionerId).maybeSingle();
  return unwrap(res, 'activities') as { bank_name: string | null; account_holder: string | null; rib: string | null } | null;
}

export async function saveBank(
  practitionerId: string,
  bank: { bank_name: string; account_holder: string; rib: string }
) {
  unwrap(
    await getSupabase().from('practitioner_bank_details').upsert({
      practitioner_id: practitionerId,
      bank_name: bank.bank_name.trim() || null,
      account_holder: bank.account_holder.trim() || null,
      rib: bank.rib.trim() || null,
    }),
    'activities'
  );
}

export async function listDocuments(practitionerId: string): Promise<PractitionerDocument[]> {
  return unwrap(
    await getSupabase()
      .from('practitioner_documents')
      .select('*')
      .eq('practitioner_id', practitionerId)
      .order('created_at', { ascending: false }),
    'activities'
  ) as PractitionerDocument[];
}

export async function uploadDocument(practitionerId: string, kind: PractitionerDocument['kind'], file: File) {
  const path = `${practitionerId}/${crypto.randomUUID()}-${file.name}`;
  const up = await getSupabase().storage.from('practitioner-documents').upload(path, file, { upsert: false });
  if (up.error) throw up.error;
  unwrap(
    await getSupabase().from('practitioner_documents').insert({
      practitioner_id: practitionerId,
      kind,
      file_name: file.name,
      storage_path: path,
      mime_type: file.type,
    }),
    'activities'
  );
}

export async function downloadDocument(path: string) {
  const res = await getSupabase().storage.from('practitioner-documents').createSignedUrl(path, 60);
  if (res.error || !res.data) throw res.error ?? new Error('Téléchargement impossible.');
  return res.data.signedUrl;
}

function toCompensation(r: Record<string, unknown>): CompensationRow {
  return {
    ...(r as unknown as CompensationRow),
    client_amount: r.client_amount == null ? null : num(r.client_amount),
    compensation_amount: r.compensation_amount == null ? null : num(r.compensation_amount),
    rate_value: r.rate_value == null ? null : num(r.rate_value),
  };
}

export async function listCompensation(practitionerId: string): Promise<CompensationRow[]> {
  const rows = unwrap(
    await getSupabase()
      .from('practitioner_compensation_rows')
      .select('*')
      .eq('practitioner_id', practitionerId)
      .order('starts_at', { ascending: false }),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map(toCompensation);
}

export async function listAllCompensation(): Promise<CompensationRow[]> {
  const rows = unwrap(
    await getSupabase().from('practitioner_compensation_rows').select('*').order('starts_at', { ascending: false }),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map(toCompensation);
}

export async function listSettlements(practitionerId: string): Promise<PractitionerSettlement[]> {
  const rows = unwrap(
    await getSupabase()
      .from('practitioner_settlements')
      .select('*')
      .eq('practitioner_id', practitionerId)
      .order('paid_on', { ascending: false }),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map((r) => ({ ...(r as unknown as PractitionerSettlement), amount: num(r.amount) }));
}

export async function listSettlementsBetween(from: string, to: string): Promise<PractitionerSettlement[]> {
  const rows = unwrap(
    await getSupabase()
      .from('practitioner_settlements')
      .select('*')
      .gte('paid_on', from)
      .lte('paid_on', to)
      .order('paid_on', { ascending: false }),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map((r) => ({ ...(r as unknown as PractitionerSettlement), amount: num(r.amount) }));
}

export async function settlePractitioner(input: {
  practitionerId: string;
  sessionIds: string[];
  paidOn: string;
  method: SettlementMethod;
  reference: string;
  comment: string;
}) {
  const res = await getSupabase().rpc('settle_practitioner', {
    p_practitioner_id: input.practitionerId,
    p_session_ids: input.sessionIds,
    p_paid_on: input.paidOn,
    p_method: input.method,
    p_reference: input.reference,
    p_comment: input.comment,
  });
  return unwrap(res, 'activities') as string;
}

export async function getClientRef(clientId: string, activityId: string, subtypeId: string | null) {
  let q = getSupabase()
    .from('client_practitioner_refs')
    .select('practitioner_id')
    .eq('client_id', clientId)
    .eq('activity_id', activityId);
  q = subtypeId ? q.eq('subtype_id', subtypeId) : q.is('subtype_id', null);
  const res = await q.maybeSingle();
  const row = unwrap(res, 'activities') as { practitioner_id: string } | null;
  return row?.practitioner_id ?? null;
}

export async function saveClientRef(
  clientId: string,
  activityId: string,
  subtypeId: string | null,
  practitionerId: string | null
) {
  let del = getSupabase().from('client_practitioner_refs').delete().eq('client_id', clientId).eq('activity_id', activityId);
  del = subtypeId ? del.eq('subtype_id', subtypeId) : del.is('subtype_id', null);
  unwrap(await del, 'activities');
  if (!practitionerId) return;
  unwrap(
    await getSupabase().from('client_practitioner_refs').insert({
      client_id: clientId,
      activity_id: activityId,
      subtype_id: subtypeId,
      practitioner_id: practitionerId,
    }),
    'activities'
  );
}

export async function listClientRefs(clientId: string) {
  return unwrap(
    await getSupabase()
      .from('client_practitioner_refs')
      .select('*, activity:activities(name), subtype:activity_subtypes(name), practitioner:practitioners(first_name, last_name)')
      .eq('client_id', clientId),
    'activities'
  ) as Array<{
    id: string;
    activity_id: string;
    subtype_id: string | null;
    practitioner_id: string;
    activity: { name: string } | null;
    subtype: { name: string } | null;
    practitioner: { first_name: string; last_name: string } | null;
  }>;
}

export type PractitionerSessionRow = {
  id: string;
  starts_at: string;
  appointment_type: string;
  status: string;
  client: { first_name: string; last_name: string } | null;
  activity: { name: string } | null;
  subtype: { name: string } | null;
};

function oneRel<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export async function listPractitionerSessions(practitionerId: string): Promise<PractitionerSessionRow[]> {
  const res = await getSupabase()
    .from('sessions')
    .select('id, starts_at, appointment_type, status, client:clients(first_name, last_name), activity:activities(name), subtype:activity_subtypes(name)')
    .eq('practitioner_id', practitionerId)
    .order('starts_at', { ascending: false });
  const rows = unwrap(res, 'activities') as Array<{
    id: string;
    starts_at: string;
    appointment_type: string;
    status: string;
    client: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
    activity: { name: string } | { name: string }[] | null;
    subtype: { name: string } | { name: string }[] | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    starts_at: row.starts_at,
    appointment_type: row.appointment_type,
    status: row.status,
    client: oneRel(row.client),
    activity: oneRel(row.activity),
    subtype: oneRel(row.subtype),
  }));
}
