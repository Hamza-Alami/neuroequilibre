import { getSupabase } from '@/lib/supabase/client';
import type { AppointmentPayment, PaymentMethod } from '@/lib/types';
import { unwrap } from './errors';

function num(v: unknown) {
  return v === null || v === undefined ? 0 : Number(v);
}

export async function listAppointmentPayments(sessionId: string): Promise<AppointmentPayment[]> {
  const rows = unwrap(
    await getSupabase().from('appointment_payments').select('*').eq('session_id', sessionId).order('paid_on'),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map((r) => ({ ...(r as unknown as AppointmentPayment), amount: num(r.amount) }));
}

export async function listAppointmentPaymentsBetween(from: string, to: string) {
  const rows = unwrap(
    await getSupabase()
      .from('appointment_payments')
      .select(
        '*, session:sessions(client_id, appointment_type, client_price, activity:activities(name, kind), client:clients(id, code, first_name, last_name))'
      )
      .gte('paid_on', from)
      .lte('paid_on', to)
      .order('paid_on'),
    'activities'
  ) as Record<string, unknown>[];
  return rows.map((r) => ({ ...(r as unknown as AppointmentPayment), amount: num(r.amount), session: r.session }));
}

export async function addAppointmentPayment(input: {
  sessionId: string;
  amount: number;
  paidOn: string;
  method: PaymentMethod;
  note: string;
}) {
  const res = await getSupabase()
    .from('appointment_payments')
    .insert({
      session_id: input.sessionId,
      amount: input.amount,
      paid_on: input.paidOn,
      method: input.method,
      note: input.note.trim() || null,
      receipt_number: '',
    })
    .select('*')
    .single();
  const row = unwrap(res, 'activities') as Record<string, unknown>;
  return { ...(row as unknown as AppointmentPayment), amount: num(row.amount) };
}
