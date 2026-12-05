'use client';

import {
  ArrowRightLeft,
  Ban,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Percent,
  Search,
  UserCheck,
  UserX,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { SessionDetailModal } from '@/components/booking/SessionDetailModal';
import { ExportButtons } from '@/components/reports/ExportButtons';
import { PeriodCard, usePeriodFilter } from '@/components/reports/PeriodFilter';
import { BoxTag, ConsultationBadge } from '@/components/ui/Badge';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Input } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { errorMessage } from '@/lib/db/errors';
import { listConsultationsBetween } from '@/lib/db/sessions';
import { useAsync } from '@/lib/hooks';
import { monthsBetween } from '@/lib/periods';
import { CONSULTATION_STATUS_LABELS } from '@/lib/status';
import { dateKey, fmt, formatCalendarDate, formatTime, utcBounds } from '@/lib/time';
import type { ConsultationStatus, SessionWithRelations } from '@/lib/types';
import { fullName, normalizeSearch } from '@/lib/utils';

type StatusFilter = 'all' | ConsultationStatus;

function pct(part: number, total: number): string {
  if (total <= 0) return '—';
  const val = Math.round((part / total) * 1000) / 10;
  return `${val.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

export default function ConsultationsReportPage() {
  const { settings } = useApp();
  const filter = usePeriodFilter();
  const { period } = filter;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<SessionWithRelations | null>(null);

  const consultations = useAsync(() => {
    if (!period.valid) return Promise.resolve([]);
    const { start, end } = utcBounds(period.from, period.to);
    return listConsultationsBetween(start, end);
  }, [period.from, period.to, period.valid]);

  const list = useMemo(() => consultations.data ?? [], [consultations.data]);

  const stats = useMemo(() => {
    const counts: Record<ConsultationStatus, number> = {
      scheduled: 0,
      cancelled: 0,
      no_show: 0,
      completed_not_converted: 0,
      converted: 0,
    };
    for (const item of list) {
      const st = item.consultation_status ?? 'scheduled';
      counts[st] += 1;
    }
    const closed = counts.cancelled + counts.no_show + counts.completed_not_converted + counts.converted;
    const honoured = counts.completed_not_converted + counts.converted;
    return {
      totalReserved: list.length,
      ...counts,
      closed,
      honoured,
      globalConversionRate: pct(counts.converted, closed),
      presentConversionRate: pct(counts.converted, honoured),
      cancellationRate: pct(counts.cancelled, closed),
      noShowRate: pct(counts.no_show, closed),
    };
  }, [list]);

  const rows = useMemo(() => {
    const q = normalizeSearch(query);
    return list.filter((s) => {
      const st = s.consultation_status ?? 'scheduled';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (q && !normalizeSearch(`${s.client?.code ?? ''} ${s.client?.first_name ?? ''} ${s.client?.last_name ?? ''}`).includes(q)) {
        return false;
      }
      return true;
    });
  }, [list, statusFilter, query]);

  const months = useMemo(() => {
    if (!period.valid) return [];
    const keys = monthsBetween(period.from, period.to);
    if (keys.length < 2 || keys.length > 24) return [];
    return keys.map((m) => {
      const inMonth = list.filter((s) => dateKey(s.starts_at).startsWith(m));
      const converted = inMonth.filter((s) => s.consultation_status === 'converted').length;
      const notConverted = inMonth.filter((s) => s.consultation_status === 'completed_not_converted').length;
      const cancelled = inMonth.filter((s) => s.consultation_status === 'cancelled').length;
      const noShow = inMonth.filter((s) => s.consultation_status === 'no_show').length;
      const scheduled = inMonth.filter((s) => (s.consultation_status ?? 'scheduled') === 'scheduled').length;
      const closed = converted + notConverted + cancelled + noShow;
      return {
        month: m,
        total: inMonth.length,
        converted,
        notConverted,
        cancelled,
        noShow,
        scheduled,
        closed,
      };
    });
  }, [period.valid, period.from, period.to, list]);

  const maxMonth = Math.max(1, ...months.map((m) => m.total));

  function buildExport() {
    const subtitle = [
      period.label[0]?.toUpperCase() + period.label.slice(1),
      statusFilter !== 'all' ? CONSULTATION_STATUS_LABELS[statusFilter] : '',
      query ? `Recherche : ${query}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      centreName: settings.centre_name,
      title: 'Suivi des consultations',
      subtitle,
      fileBase: `suivi-consultations-${period.from}_${period.to}`,
      orientation: 'landscape' as const,
      columns: [
        { header: 'Date', width: 24 },
        { header: 'Heure', width: 18 },
        { header: 'Code', width: 22 },
        { header: 'Client' },
        { header: 'Box', width: 26 },
        { header: 'Statut', width: 42 },
        { header: 'Convertie le', width: 32 },
        { header: 'Notes' },
      ],
      rows: rows.map((s) => [
        formatCalendarDate(dateKey(s.starts_at), 'dd/MM/yyyy'),
        formatTime(s.starts_at),
        s.client?.code ?? '',
        fullName(s.client),
        s.box?.name ?? '',
        CONSULTATION_STATUS_LABELS[s.consultation_status ?? 'scheduled'],
        s.converted_at ? fmt(s.converted_at, 'dd/MM/yyyy HH:mm') : '',
        s.notes ?? '',
      ]),
      summary: [
        `Total réservées : ${stats.totalReserved} (dont ${stats.scheduled} planifiée(s) hors clôture)`,
        `Clôturées : ${stats.closed} (Converties : ${stats.converted} · Réalisées non conv. : ${stats.completed_not_converted} · Annulées : ${stats.cancelled} · Non honorées : ${stats.no_show})`,
        `Conversion globale : ${stats.globalConversionRate} · Conversion présents : ${stats.presentConversionRate}`,
        `Taux d’annulation : ${stats.cancellationRate} · Taux d’absentéisme : ${stats.noShowRate}`,
      ],
    };
  }

  return (
    <>
      <PeriodCard filter={filter} />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard icon={ClipboardList} label="Total réservées" value={consultations.loading ? '…' : stats.totalReserved} hint="Sur la période" />
        <StatCard
          icon={CalendarClock}
          tone="muted"
          label="Planifiées"
          value={consultations.loading ? '…' : stats.scheduled}
          hint="Hors taux clôturés"
        />
        <StatCard
          icon={Ban}
          tone="gold"
          label="Annulées"
          value={consultations.loading ? '…' : stats.cancelled}
          hint={`${stats.cancellationRate} des clôturées`}
        />
        <StatCard
          icon={UserX}
          tone="gold"
          label="Non honorées"
          value={consultations.loading ? '…' : stats.no_show}
          hint={`${stats.noShowRate} des clôturées`}
        />
        <StatCard
          icon={UserCheck}
          tone="navy"
          label="Réalisées non conv."
          value={consultations.loading ? '…' : stats.completed_not_converted}
          hint="Honorées sans conversion"
        />
        <StatCard
          icon={ArrowRightLeft}
          tone="success"
          label="Converties (1re séance)"
          value={consultations.loading ? '…' : stats.converted}
          hint="Passées en séance n°1"
        />
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Percent}
          tone="success"
          label="Conversion globale"
          value={consultations.loading ? '…' : stats.globalConversionRate}
          hint={`${stats.converted} / ${stats.closed} clôturées`}
        />
        <StatCard
          icon={CheckCircle2}
          tone="success"
          label="Conversion des présents"
          value={consultations.loading ? '…' : stats.presentConversionRate}
          hint={`${stats.converted} / ${stats.honoured} honorées`}
        />
        <StatCard
          icon={Ban}
          tone="gold"
          label="Taux d’annulation"
          value={consultations.loading ? '…' : stats.cancellationRate}
          hint={`${stats.cancelled} / ${stats.closed} clôturées`}
        />
        <StatCard
          icon={UserX}
          tone="gold"
          label="Taux d’absentéisme"
          value={consultations.loading ? '…' : stats.noShowRate}
          hint={`${stats.no_show} / ${stats.closed} clôturées`}
        />
      </div>

      {months.length > 0 && (
        <Card className="mb-6">
          <CardHeader
            title="Évolution mensuelle des consultations"
            description="Répartition mensuelle entre converties, réalisées non converties, annulées, non honorées et planifiées."
          />
          <div className="space-y-3">
            {months.map((m) => (
              <div key={m.month} className="grid grid-cols-[110px_1fr] items-center gap-4 text-[13px]">
                <span className="capitalize text-ink-soft">{formatCalendarDate(`${m.month}-01`, 'MMM yyyy')}</span>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div
                      className="h-2 rounded-full bg-success"
                      style={{ width: `${(m.converted / maxMonth) * 100}%`, minWidth: m.converted ? 4 : 0 }}
                    />
                    <span className="tabular text-[12px] text-ink-muted">
                      {m.total} réservée(s) · {m.converted} convertie(s) ({pct(m.converted, m.closed)}) · {m.notConverted} réalisée(s) non conv. ·{' '}
                      {m.cancelled} annulée(s) · {m.noShow} non honorée(s)
                      {m.scheduled > 0 ? ` · ${m.scheduled} planifiée(s)` : ''}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative w-full lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Code ou nom du client…"
                className="h-9 pl-9 text-[13px]"
              />
            </div>
            <Segmented
              size="sm"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'Toutes', count: stats.totalReserved },
                { value: 'scheduled', label: 'Planifiées', count: stats.scheduled },
                { value: 'converted', label: 'Converties', count: stats.converted },
                { value: 'completed_not_converted', label: 'Non conv.', count: stats.completed_not_converted },
                { value: 'cancelled', label: 'Annulées', count: stats.cancelled },
                { value: 'no_show', label: 'Non honorées', count: stats.no_show },
              ]}
            />
          </div>
          <ExportButtons build={buildExport} disabled={!period.valid || consultations.loading || !rows.length} />
        </div>

        {consultations.error ? (
          <div className="p-5">
            <Alert tone="error">{errorMessage(consultations.error)}</Alert>
          </div>
        ) : consultations.loading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="Aucune consultation"
            description="Aucune consultation enregistrée sur cette période avec ces filtres."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead>
                <tr className="border-b border-line bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-3 py-3">Horaire</th>
                  <th className="px-3 py-3">Client</th>
                  <th className="px-3 py-3">Box</th>
                  <th className="px-3 py-3">Statut</th>
                  <th className="px-5 py-3">Conversion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setSelected(s)}
                    className="cursor-pointer hover:bg-surface-muted/70"
                  >
                    <td className="tabular px-5 py-2.5 text-[13px] text-ink-soft">
                      {formatCalendarDate(dateKey(s.starts_at), 'dd/MM/yyyy')}
                    </td>
                    <td className="tabular px-3 py-2.5 text-[13px] font-medium text-ink">
                      {formatTime(s.starts_at)}
                    </td>
                    <td className="px-3 py-2.5 text-[14px]">
                      {s.client ? (
                        <Link
                          href={`/clients/${s.client_id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-medium text-ink hover:text-navy hover:underline"
                        >
                          {fullName(s.client)}
                        </Link>
                      ) : (
                        '—'
                      )}
                      {s.client?.code && <span className="tabular ml-2 text-[12px] text-ink-muted">{s.client.code}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {s.box ? <BoxTag name={s.box.name} color={s.box.color} /> : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <ConsultationBadge status={s.consultation_status ?? 'scheduled'} />
                    </td>
                    <td className="px-5 py-2.5 text-[13px] text-ink-soft">
                      {s.converted_at ? (
                        <span>
                          Convertie le {fmt(s.converted_at, 'dd/MM/yyyy')}
                          {s.session_number ? ` · Séance n°${s.session_number}` : ''}
                        </span>
                      ) : (
                        <span className="text-ink-muted/60">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="border-t border-line px-5 py-3 text-[12px] text-ink-muted">
          Clôturées = annulées + non honorées + réalisées non converties + converties. Honorées = réalisées non converties + converties. Les
          consultations planifiées ne sont pas comptées dans les taux.
        </p>
      </Card>

      <SessionDetailModal
        session={selected}
        onClose={() => setSelected(null)}
        onChanged={() => consultations.reload({ silent: true })}
      />
    </>
  );
}
