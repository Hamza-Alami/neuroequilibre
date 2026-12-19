import { getSupabase } from '@/lib/supabase/client';
import type { Activity, ActivitySubtype } from '@/lib/types';
import { unwrap } from './errors';

function num(v: unknown) {
  return v === null || v === undefined ? 0 : Number(v);
}

function toActivity(row: Record<string, unknown>): Activity {
  return {
    ...(row as unknown as Activity),
    default_consultation_price: num(row.default_consultation_price),
    default_consultation_minutes: num(row.default_consultation_minutes),
    default_session_minutes: num(row.default_session_minutes),
    default_session_price: row.default_session_price == null ? null : num(row.default_session_price),
  };
}

export async function listActivities({ includeInactive = false } = {}): Promise<Activity[]> {
  let q = getSupabase().from('activities').select('*').order('sort_order').order('name');
  if (!includeInactive) q = q.eq('is_active', true);
  const res = await q;
  if (res.error && (res.error.code === 'PGRST205' || res.error.code === '42P01')) {
    throw Object.assign(new Error('activities'), { code: res.error.code });
  }
  return (unwrap(res, 'activities') as Record<string, unknown>[]).map(toActivity);
}

export async function listSubtypes(activityId?: string, { includeInactive = false } = {}): Promise<ActivitySubtype[]> {
  let q = getSupabase().from('activity_subtypes').select('*').order('sort_order').order('name');
  if (activityId) q = q.eq('activity_id', activityId);
  if (!includeInactive) q = q.eq('is_active', true);
  return unwrap(await q, 'activities') as ActivitySubtype[];
}

export async function createActivity(input: Pick<Activity, 'name' | 'kind'> & Partial<Activity>, sortOrder: number) {
  const code = input.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || `activite-${sortOrder}`;
  unwrap(
    await getSupabase().from('activities').insert({
      code: `${code}-${sortOrder}`,
      name: input.name.trim(),
      kind: input.kind ?? 'other',
      requires_subtype: input.requires_subtype ?? true,
      practitioner_optional: true,
      consultation_billable: input.consultation_billable ?? true,
      default_consultation_price: input.default_consultation_price ?? 0,
      default_consultation_minutes: input.default_consultation_minutes ?? 45,
      default_session_minutes: input.default_session_minutes ?? 45,
      default_session_price: input.default_session_price ?? null,
      sort_order: sortOrder,
    }),
    'activities'
  );
}

export async function updateActivity(id: string, patch: Partial<Activity>) {
  unwrap(await getSupabase().from('activities').update(patch).eq('id', id), 'activities');
}

export async function deleteActivity(id: string) {
  const res = await getSupabase().rpc('delete_activity', { p_id: id });
  return unwrap(res, 'activities') as string;
}

export async function createSubtype(activityId: string, name: string, sortOrder: number) {
  unwrap(
    await getSupabase().from('activity_subtypes').insert({
      activity_id: activityId,
      name: name.trim(),
      sort_order: sortOrder,
    }),
    'activities'
  );
}

export async function updateSubtype(id: string, patch: Partial<Pick<ActivitySubtype, 'name' | 'is_active' | 'sort_order'>>) {
  unwrap(await getSupabase().from('activity_subtypes').update(patch).eq('id', id), 'activities');
}

export async function deleteSubtype(id: string) {
  const res = await getSupabase().rpc('delete_activity_subtype', { p_id: id });
  return unwrap(res, 'activities') as string;
}
