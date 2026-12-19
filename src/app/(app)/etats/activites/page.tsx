'use client';

import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { PeriodCard, usePeriodFilter } from '@/components/reports/PeriodFilter';
import { Card, StatCard } from '@/components/ui/Card';
import { Alert, PageLoader } from '@/components/ui/Feedback';
import { Select } from '@/components/ui/Field';
import { listActivities, listSubtypes } from '@/lib/db/activities';
import { listAppointmentPaymentsBetween } from '@/lib/db/appointment-payments';
import { errorMessage } from '@/lib/db/errors';
import { listPackSales } from '@/lib/db/packs';
import { listAllCompensation, listPractitioners, listSettlementsBetween } from '@/lib/db/practitioners';
import { listSessionsBetween } from '@/lib/db/sessions';
import { useAsync } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { utcBounds } from '@/lib/time';
import { isConsultation } from '@/lib/status';

export default function ActivitiesReportPage() {
  const { settings, isAdmin } = useApp();
  const money = (n: number) => formatMoney(n, settings.currency_label);
  const filter = usePeriodFilter();
  const { period } = filter;
  const [activityId, setActivityId] = useState('all');
  const [subtypeId, setSubtypeId] = useState('all');
  const [practitionerId, setPractitionerId] = useState('all');

  const data = useAsync(async () => {
    if (!period.valid) return null;
    const { start, end } = utcBounds(period.from, period.to);
    const [sessions, activities, subtypes, practitioners, payments, sales] = await Promise.all([
      listSessionsBetween(start, end),
      listActivities({ includeInactive: true }),
      listSubtypes(undefined, { includeInactive: true }),
      listPractitioners({ includeInactive: true }),
      listAppointmentPaymentsBetween(period.from, period.to),
      listPackSales(),
    ]);
    const compensation = isAdmin ? await listAllCompensation() : [];
    const settlements = isAdmin ? await listSettlementsBetween(period.from, period.to) : [];
    return { sessions, activities, subtypes, practitioners, payments, sales, compensation, settlements };
  }, [period.from, period.to, period.valid, isAdmin]);

  const sessions = useMemo(() => {
    return (data.data?.sessions ?? []).filter((s) => {
      if (activityId !== 'all' && s.activity_id !== activityId) return false;
      if (subtypeId !== 'all' && s.subtype_id !== subtypeId) return false;
      if (practitionerId !== 'all' && s.practitioner_id !== practitionerId) return false;
      return true;
    });
  }, [data.data, activityId, subtypeId, practitionerId]);

  const stats = useMemo(() => {
    const consultations = sessions.filter(isConsultation);
    const seances = sessions.filter((s) => !isConsultation(s));
    const clients = new Set(sessions.map((s) => s.client_id)).size;
    const done = sessions.filter(
      (s) =>
        (isConsultation(s) && (s.consultation_status === 'completed_not_converted' || s.consultation_status === 'converted')) ||
        (!isConsultation(s) && s.status === 'completed')
    ).length;
    const cancelled = sessions.filter((s) => s.status === 'cancelled' || s.consultation_status === 'cancelled').length;
    const noShow = sessions.filter((s) => s.consultation_status === 'no_show').length;
    return { consultations: consultations.length, seances: seances.length, clients, done, cancelled, noShow };
  }, [sessions]);

  const finance = useMemo(() => {
    const rows = (data.data?.compensation ?? []).filter((r) => {
      if (activityId !== 'all' && r.activity_id !== activityId) return false;
      if (subtypeId !== 'all' && r.subtype_id !== subtypeId) return false;
      if (practitionerId !== 'all' && r.practitioner_id !== practitionerId) return false;
      const day = r.starts_at.slice(0, 10);
      return period.valid && day >= period.from && day <= period.to;
    });
    const ca = rows.reduce((a, r) => a + (r.client_amount ?? 0), 0);
    const rem = rows.reduce((a, r) => a + (r.compensation_amount ?? 0), 0);
    const paid = rows.filter((r) => r.pay_status === 'settled').reduce((a, r) => a + (r.compensation_amount ?? 0), 0);
    const payable = rows.filter((r) => r.pay_status === 'payable').reduce((a, r) => a + (r.compensation_amount ?? 0), 0);
    const awaiting = rows.filter((r) => r.pay_status === 'awaiting_client').reduce((a, r) => a + (r.compensation_amount ?? 0), 0);
    const collected = (data.data?.payments ?? []).reduce((a, p) => a + p.amount, 0);
    return { ca, rem, paid, payable, awaiting, collected, centre: ca - rem };
  }, [data.data, activityId, subtypeId, practitionerId, period]);

  if (data.loading && !data.data) return <PageLoader />;
  if (data.error) return <Alert tone="error">{errorMessage(data.error)}</Alert>;

  return (
    <>
      <PeriodCard filter={filter} />
      <Card className="mb-4">
        <div className="flex flex-wrap gap-2">
          <Select value={activityId} onChange={(e) => setActivityId(e.target.value)} className="w-48">
            <option value="all">Toutes activités</option>
            {(data.data?.activities ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          <Select value={subtypeId} onChange={(e) => setSubtypeId(e.target.value)} className="w-44">
            <option value="all">Sous-activités</option>
            {(data.data?.subtypes ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select value={practitionerId} onChange={(e) => setPractitionerId(e.target.value)} className="w-48">
            <option value="all">Tous intervenants</option>
            {(data.data?.practitioners ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.first_name} {p.last_name}
              </option>
            ))}
          </Select>
        </div>
      </Card>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Consultations" value={String(stats.consultations)} />
        <StatCard label="Séances" value={String(stats.seances)} />
        <StatCard label="Clients" value={String(stats.clients)} />
        <StatCard label="Réalisées" value={String(stats.done)} />
        <StatCard label="Annulées" value={String(stats.cancelled)} />
        <StatCard label="Non honorées" value={String(stats.noShow)} />
      </div>
      {isAdmin && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="CA des prestations suivies" value={money(finance.ca)} hint="Séances de pack valorisées au prix unitaire, sans double compte de la vente." />
          <StatCard label="Encaissements hors pack" value={money(finance.collected)} />
          <StatCard label="Rémunérations calculées" value={money(finance.rem)} />
          <StatCard label="Déjà versées" value={money(finance.paid)} />
          <StatCard label="Restant à régler" value={money(finance.payable)} />
          <StatCard label="En attente paiement client" value={money(finance.awaiting)} />
          <StatCard label="Part centre" value={money(finance.centre)} />
        </div>
      )}
    </>
  );
}
