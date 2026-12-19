'use client';

import { useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { addAppointmentPayment, listAppointmentPayments } from '@/lib/db/appointment-payments';
import {
  downloadReportFile,
  getReportBySession,
  listReportFiles,
  saveReport,
  uploadReportFile,
} from '@/lib/db/confidential-reports';
import { listPractitioners } from '@/lib/db/practitioners';
import { updateSession } from '@/lib/db/sessions';
import { useAsync } from '@/lib/hooks';
import { formatMoney, parseAmount } from '@/lib/money';
import { todayKey } from '@/lib/time';
import type { PaymentMethod, SessionWithRelations } from '@/lib/types';
import { PAYMENT_METHODS } from '@/lib/db/packs';

export function AppointmentExtras({ session, onChanged }: { session: SessionWithRelations; onChanged: () => void }) {
  const { isAdmin, settings } = useApp();
  const toast = useToast();
  const accomp = session.activity?.kind && session.activity.kind !== 'neurofeedback';
  const billable = (session.client_price ?? 0) > 0;
  const practitioners = useAsync(() => listPractitioners({ includeInactive: true }), []);
  const payments = useAsync(() => (billable ? listAppointmentPayments(session.id) : Promise.resolve([])), [session.id, billable]);
  const report = useAsync(
    () => (isAdmin && accomp ? getReportBySession(session.id) : Promise.resolve(null)),
    [session.id, isAdmin, accomp]
  );
  const files = useAsync(
    () => (report.data ? listReportFiles(report.data.id) : Promise.resolve([])),
    [report.data?.id]
  );

  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('especes');
  const [body, setBody] = useState('');
  const [reco, setReco] = useState('');
  const paid = (payments.data ?? []).reduce((a, p) => a + p.amount, 0);

  return (
    <div className="space-y-4 border-t border-line pt-4">
      <p className="text-[13px] text-ink-soft">
        {session.activity?.name ?? 'Activité'}
        {session.subtype?.name ? ` · ${session.subtype.name}` : ''}
        {' · '}
        {session.practitioner
          ? `${session.practitioner.first_name} ${session.practitioner.last_name}`
          : 'Intervenant non affecté'}
      </p>

      {accomp && (
        <Field label="Intervenant">
          <Select
            value={session.practitioner_id ?? ''}
            onChange={async (e) => {
              try {
                await updateSession(session.id, { practitioner_id: e.target.value || null });
                toast.success('Intervenant mis à jour.');
                onChanged();
              } catch (err) {
                toast.error(err);
              }
            }}
          >
            <option value="">Intervenant non affecté</option>
            {(practitioners.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.first_name} {p.last_name}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {billable && (
        <div className="rounded-xl bg-surface-muted p-3">
          <p className="text-[13px] font-medium text-ink">
            Tarif {formatMoney(session.client_price ?? 0, settings.currency_label)} · encaissé{' '}
            {formatMoney(paid, settings.currency_label)}
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Montant" />
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHODS[m]}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              onClick={async () => {
                const n = parseAmount(amount);
                if (!Number.isFinite(n) || n <= 0) return;
                try {
                  await addAppointmentPayment({
                    sessionId: session.id,
                    amount: n,
                    paidOn: todayKey(),
                    method,
                    note: '',
                  });
                  setAmount('');
                  toast.success('Encaissement enregistré.');
                  await payments.reload({ silent: true });
                  onChanged();
                } catch (e) {
                  toast.error(e);
                }
              }}
            >
              Encaisser
            </Button>
          </div>
        </div>
      )}

      {isAdmin && accomp && (
        <div className="space-y-2">
          <p className="text-[13px] font-medium text-ink">Compte rendu confidentiel</p>
          <Textarea
            value={body || report.data?.body || ''}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Compte rendu"
          />
          <Textarea
            value={reco || report.data?.recommendations || ''}
            onChange={(e) => setReco(e.target.value)}
            placeholder="Recommandations éventuelles"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                const id = await saveReport({
                  sessionId: session.id,
                  clientId: session.client_id,
                  practitionerId: session.practitioner_id,
                  body: body || report.data?.body || '',
                  recommendations: reco || report.data?.recommendations || '',
                });
                toast.success('Compte rendu enregistré.');
                await report.reload({ silent: true });
                return id;
              } catch (e) {
                toast.error(e);
              }
            }}
          >
            Enregistrer le compte rendu
          </Button>
          {report.data && (
            <Input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file || !report.data) return;
                await uploadReportFile(report.data.id, file);
                await files.reload({ silent: true });
              }}
            />
          )}
          <ul className="text-[12px]">
            {(files.data ?? []).map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className="text-navy hover:underline"
                  onClick={async () => window.open(await downloadReportFile(f.storage_path), '_blank')}
                >
                  {f.file_name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
