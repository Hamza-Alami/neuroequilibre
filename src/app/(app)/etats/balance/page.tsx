'use client';

import { ArrowDownCircle, ArrowUpCircle, Package, Receipt, Scale } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { ExportButtons } from '@/components/reports/ExportButtons';
import { PeriodCard, usePeriodFilter } from '@/components/reports/PeriodFilter';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Segmented } from '@/components/ui/Segmented';
import { CHARGE_PAYMENT_METHODS, listChargesBetween } from '@/lib/db/charges';
import { errorMessage } from '@/lib/db/errors';
import { listAppointmentPaymentsBetween } from '@/lib/db/appointment-payments';
import { listPackSales, listPaymentsBetween, PAYMENT_METHODS } from '@/lib/db/packs';
import { listSettlementsBetween } from '@/lib/db/practitioners';
import { useAsync } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { monthsBetween } from '@/lib/periods';
import { formatCalendarDate } from '@/lib/time';
import type { ChargePaymentMethod, PaymentMethod } from '@/lib/types';
import { cn } from '@/lib/utils';

type View = 'summary' | 'income' | 'expenses';

/**
 * Rapprochement entrées / sorties par canal : espèces ↔ Caisse, carte ↔ Carte bancaire,
 * virement ↔ Application bancaire. Chèques et « autre » n'ont pas de sortie équivalente.
 */
const CHANNELS: { key: string; label: string; income: PaymentMethod[]; expense: ChargePaymentMethod | null }[] = [
  { key: 'caisse', label: 'Caisse', income: ['especes'], expense: 'caisse' },
  { key: 'carte', label: 'Carte bancaire', income: ['carte'], expense: 'carte_bancaire' },
  { key: 'app', label: 'Application bancaire', income: ['virement'], expense: 'application_bancaire' },
  { key: 'autres', label: 'Autres (chèques, divers)', income: ['cheque', 'autre'], expense: null },
];

const signed = (n: number, money: (n: number) => string) => (n > 0 ? `+${money(n)}` : money(n));
const netTone = (n: number) => (n > 0 ? 'text-success' : n < 0 ? 'text-danger' : 'text-ink');

export default function BalanceReportPage() {
  const { settings, isAdmin } = useApp();
  const money = (n: number) => formatMoney(n, settings.currency_label);
  const filter = usePeriodFilter();
  const { period } = filter;
  const [view, setView] = useState<View>('summary');

  const payments = useAsync(
    () => (period.valid ? listPaymentsBetween(period.from, period.to) : Promise.resolve([])),
    [period.from, period.to, period.valid]
  );
  const charges = useAsync(
    () => (period.valid ? listChargesBetween(period.from, period.to) : Promise.resolve([])),
    [period.from, period.to, period.valid]
  );
  const sales = useAsync(() => listPackSales(), []);
  const extras = useAsync(
    () => (period.valid ? listAppointmentPaymentsBetween(period.from, period.to).catch(() => []) : Promise.resolve([])),
    [period.from, period.to, period.valid]
  );
  const settlements = useAsync(
    () => (period.valid && isAdmin ? listSettlementsBetween(period.from, period.to).catch(() => []) : Promise.resolve([])),
    [period.from, period.to, period.valid, isAdmin]
  );

  const incomeList = useMemo(() => {
    const pack = payments.data ?? [];
    const extra = (extras.data ?? []).map((p) => ({
      ...p,
      client_pack: {
        pack_name: 'Rendez-vous',
        client: (p.session as { client?: { id: string; code: string; first_name: string; last_name: string } } | null)?.client ?? null,
      },
    }));
    return [...pack, ...extra];
  }, [payments.data, extras.data]);
  const expenseList = useMemo(() => {
    const base = charges.data ?? [];
    const paid = (settlements.data ?? []).map((s) => ({
      id: s.id,
      spent_on: s.paid_on,
      label: 'Règlement intervenant',
      amount: s.amount,
      payment_method: s.method === 'especes' ? ('caisse' as const) : ('application_bancaire' as const),
      category: 'Intervenants',
      reference: s.reference,
      notes: s.comment,
      created_by: s.created_by,
      created_at: s.created_at,
      updated_at: s.created_at,
    }));
    return [...base, ...paid];
  }, [charges.data, settlements.data]);

  const periodSales = useMemo(
    () => (sales.data ?? []).filter((s) => period.valid && s.sold_on >= period.from && s.sold_on <= period.to),
    [sales.data, period.from, period.to, period.valid]
  );
  const salesAgreed = periodSales.reduce((s, p) => s + p.agreed_price, 0);

  const totalIncome = incomeList.reduce((s, p) => s + p.amount, 0);
  const totalExpense = expenseList.reduce((s, c) => s + c.amount, 0);
  const net = totalIncome - totalExpense;

  const channels = useMemo(
    () =>
      CHANNELS.map((c) => {
        const income = incomeList.filter((p) => c.income.includes(p.method)).reduce((s, p) => s + p.amount, 0);
        const expense = expenseList.filter((e) => e.payment_method === c.expense).reduce((s, e) => s + e.amount, 0);
        return { ...c, income, expense, net: income - expense };
      }),
    [incomeList, expenseList]
  );

  const incomeByMode = useMemo(
    () =>
      (Object.keys(PAYMENT_METHODS) as PaymentMethod[])
        .map((m) => ({
          method: m,
          amount: incomeList.filter((p) => p.method === m).reduce((s, p) => s + p.amount, 0),
          count: incomeList.filter((p) => p.method === m).length,
        }))
        .filter((r) => r.count > 0),
    [incomeList]
  );

  const months = useMemo(() => {
    if (!period.valid) return [];
    const keys = monthsBetween(period.from, period.to);
    if (keys.length < 2 || keys.length > 24) return [];
    return keys.map((m) => {
      const income = incomeList.filter((p) => p.paid_on.startsWith(m)).reduce((s, p) => s + p.amount, 0);
      const expense = expenseList.filter((c) => c.spent_on.startsWith(m)).reduce((s, c) => s + c.amount, 0);
      return { month: m, income, expense, net: income - expense };
    });
  }, [period.valid, period.from, period.to, incomeList, expenseList]);
  const maxMonth = Math.max(1, ...months.map((m) => Math.max(m.income, m.expense)));

  const loading = payments.loading || charges.loading;
  const error = payments.error ?? charges.error;

  function buildExport() {
    const common = {
      centreName: settings.centre_name,
      subtitle: period.label[0]?.toUpperCase() + period.label.slice(1),
      orientation: 'landscape' as const,
    };
    if (view === 'income') {
      return {
        ...common,
        title: 'Balance — entrées',
        fileBase: `balance-entrees-${period.from}_${period.to}`,
        columns: [
          { header: 'Date', width: 24 },
          { header: 'Reçu', width: 28 },
          { header: 'Client' },
          { header: 'Pack' },
          { header: 'Mode', width: 32 },
          { header: 'Montant', width: 34, align: 'right' as const },
        ],
        rows: incomeList.map((p) => [
          formatCalendarDate(p.paid_on, 'dd/MM/yyyy'),
          p.receipt_number,
          p.client_pack?.client ? `${p.client_pack.client.first_name} ${p.client_pack.client.last_name}` : '',
          p.client_pack?.pack_name ?? '',
          PAYMENT_METHODS[p.method],
          money(p.amount),
        ]),
        summary: [`${incomeList.length} règlement(s)`, `Total des entrées : ${money(totalIncome)}`],
        footer: ['Total', '', '', '', '', money(totalIncome)],
      };
    }
    if (view === 'expenses') {
      return {
        ...common,
        title: 'Balance — sorties',
        fileBase: `balance-sorties-${period.from}_${period.to}`,
        columns: [
          { header: 'Date', width: 24 },
          { header: 'Libellé' },
          { header: 'Catégorie', width: 34 },
          { header: 'Type de sortie', width: 36 },
          { header: 'Référence', width: 30 },
          { header: 'Montant', width: 34, align: 'right' as const },
        ],
        rows: expenseList.map((c) => [
          formatCalendarDate(c.spent_on, 'dd/MM/yyyy'),
          c.label,
          c.category ?? '',
          CHARGE_PAYMENT_METHODS[c.payment_method],
          c.reference ?? '',
          money(c.amount),
        ]),
        summary: [`${expenseList.length} sortie(s)`, `Total des sorties : ${money(totalExpense)}`],
        footer: ['Total', '', '', '', '', money(totalExpense)],
      };
    }
    return {
      ...common,
      title: 'Balance de la période',
      fileBase: `balance-${period.from}_${period.to}`,
      orientation: 'portrait' as const,
      columns: [
        { header: 'Canal' },
        { header: 'Entrées', width: 36, align: 'right' as const },
        { header: 'Sorties', width: 36, align: 'right' as const },
        { header: 'Solde', width: 36, align: 'right' as const },
      ],
      rows: channels.map((c) => [c.label, money(c.income), money(c.expense), money(c.net)]),
      summary: [`Entrées : ${money(totalIncome)}`, `Sorties : ${money(totalExpense)}`, `Résultat net : ${money(net)}`],
      footer: ['Total', money(totalIncome), money(totalExpense), money(net)],
    };
  }

  return (
    <>
      <PeriodCard filter={filter} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={ArrowDownCircle}
          tone="success"
          label="Entrées (encaissements)"
          value={<span className="text-[20px]">{money(totalIncome)}</span>}
          hint={`${incomeList.length} règlement(s)`}
        />
        <StatCard
          icon={ArrowUpCircle}
          tone="gold"
          label="Sorties (charges)"
          value={<span className="text-[20px]">{money(totalExpense)}</span>}
          hint={`${expenseList.length} sortie(s)`}
        />
        <StatCard
          icon={Scale}
          label="Résultat net"
          value={<span className={cn('text-[20px]', netTone(net))}>{signed(net, money)}</span>}
          hint={net >= 0 ? 'Entrées − sorties : excédent' : 'Entrées − sorties : déficit'}
        />
        <StatCard
          icon={Package}
          tone="muted"
          label="Ventes de packs (info)"
          value={<span className="text-[20px]">{money(salesAgreed)}</span>}
          hint={`${periodSales.length} pack(s) vendu(s) · hors balance (seuls les règlements encaissés comptent)`}
        />
      </div>

      {months.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Évolution mensuelle" description="Encaissements du mois, charges du mois et résultat net." />
          <div className="space-y-3">
            {months.map((m) => (
              <div key={m.month} className="grid grid-cols-[110px_1fr] items-center gap-4 text-[13px]">
                <span className="capitalize text-ink-soft">{formatCalendarDate(`${m.month}-01`, 'MMM yyyy')}</span>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="h-2 rounded-full bg-success" style={{ width: `${(m.income / maxMonth) * 100}%`, minWidth: m.income ? 4 : 0 }} />
                    <span className="tabular text-[12px] text-ink-muted">Entrées {money(m.income)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-2 rounded-full bg-gold" style={{ width: `${(m.expense / maxMonth) * 100}%`, minWidth: m.expense ? 4 : 0 }} />
                    <span className="tabular text-[12px] text-ink-muted">
                      Sorties {money(m.expense)} · <span className={netTone(m.net)}>net {signed(m.net, money)}</span>
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between">
          <Segmented
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'summary', label: 'Synthèse' },
              { value: 'income', label: 'Entrées', count: incomeList.length },
              { value: 'expenses', label: 'Sorties', count: expenseList.length },
            ]}
          />
          <ExportButtons build={buildExport} disabled={!period.valid || loading} />
        </div>

        {error ? (
          <div className="p-5">
            <Alert tone="error">{errorMessage(error)}</Alert>
          </div>
        ) : loading ? (
          <PageLoader />
        ) : view === 'summary' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    <th className="px-5 py-3">Canal</th>
                    <th className="px-3 py-3 text-right">Entrées</th>
                    <th className="px-3 py-3 text-right">Sorties</th>
                    <th className="px-5 py-3 text-right">Solde</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {channels.map((c) => (
                    <tr key={c.key}>
                      <td className="px-5 py-2.5 text-[14px] font-medium text-ink">{c.label}</td>
                      <td className="tabular px-3 py-2.5 text-right text-[13px] text-success">{money(c.income)}</td>
                      <td className="tabular px-3 py-2.5 text-right text-[13px] text-gold-700">{money(c.expense)}</td>
                      <td className={cn('tabular px-5 py-2.5 text-right text-[14px] font-medium', netTone(c.net))}>{signed(c.net, money)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line bg-surface-muted text-[13px] font-semibold">
                    <td className="px-5 py-3 text-ink">Résultat net de la période</td>
                    <td className="tabular px-3 py-3 text-right text-success">{money(totalIncome)}</td>
                    <td className="tabular px-3 py-3 text-right text-gold-700">{money(totalExpense)}</td>
                    <td className={cn('tabular px-5 py-3 text-right text-[14px]', netTone(net))}>{signed(net, money)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="border-t border-line px-5 py-3 text-[12px] text-ink-muted">
              Entrées = règlements encaissés sur la période (même source que « Packs vendus » → Encaissements). Sorties = charges de la période.
              Rapprochement par canal : espèces ↔ Caisse, carte ↔ Carte bancaire, virement ↔ Application bancaire.
            </p>
            {incomeByMode.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
                {incomeByMode.map((r) => (
                  <Badge key={r.method} tone="success">
                    {PAYMENT_METHODS[r.method]} · {money(r.amount)}
                  </Badge>
                ))}
              </div>
            )}
          </>
        ) : view === 'income' ? (
          incomeList.length === 0 ? (
            <EmptyState icon={ArrowDownCircle} title="Aucune entrée" description="Aucun règlement enregistré sur cette période." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    <th className="px-5 py-3">Date</th>
                    <th className="px-3 py-3">Reçu</th>
                    <th className="px-3 py-3">Client</th>
                    <th className="px-3 py-3">Pack</th>
                    <th className="px-3 py-3">Mode</th>
                    <th className="px-5 py-3 text-right">Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {incomeList.map((p) => (
                    <tr key={p.id}>
                      <td className="tabular px-5 py-2.5 text-[13px] text-ink-soft">{formatCalendarDate(p.paid_on, 'dd/MM/yyyy')}</td>
                      <td className="tabular px-3 py-2.5 text-[12px] text-ink-muted">{p.receipt_number}</td>
                      <td className="px-3 py-2.5 text-[14px]">
                        {p.client_pack?.client ? (
                          <Link href={`/clients/${p.client_pack.client.id}?tab=packs`} className="font-medium text-ink hover:text-navy hover:underline">
                            {p.client_pack.client.first_name} {p.client_pack.client.last_name}
                          </Link>
                        ) : (
                          '—'
                        )}
                        <span className="tabular ml-2 text-[12px] text-ink-muted">{p.client_pack?.client?.code}</span>
                      </td>
                      <td className="px-3 py-2.5 text-[13px] text-ink-soft">{p.client_pack?.pack_name}</td>
                      <td className="px-3 py-2.5 text-[13px] text-ink-soft">
                        {PAYMENT_METHODS[p.method]}
                        {p.note && <span className="text-ink-muted"> · {p.note}</span>}
                      </td>
                      <td className="tabular px-5 py-2.5 text-right text-[14px] font-medium text-ink">{money(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line bg-surface-muted">
                    <td colSpan={5} className="px-5 py-3 text-[13px] font-semibold text-ink">
                      Total des entrées
                    </td>
                    <td className="tabular px-5 py-3 text-right text-[14px] font-semibold text-success">{money(totalIncome)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : expenseList.length === 0 ? (
          <EmptyState icon={Receipt} title="Aucune sortie" description="Aucune charge enregistrée sur cette période." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="border-b border-line bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-3 py-3">Libellé</th>
                  <th className="px-3 py-3">Catégorie</th>
                  <th className="px-3 py-3">Type de sortie</th>
                  <th className="px-3 py-3">Référence</th>
                  <th className="px-5 py-3 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {expenseList.map((c) => (
                  <tr key={c.id}>
                    <td className="tabular px-5 py-2.5 text-[13px] text-ink-soft">{formatCalendarDate(c.spent_on, 'dd/MM/yyyy')}</td>
                    <td className="px-3 py-2.5 text-[14px] font-medium text-ink">{c.label}</td>
                    <td className="px-3 py-2.5 text-[13px] text-ink-soft">{c.category ?? <span className="text-ink-muted/60">—</span>}</td>
                    <td className="px-3 py-2.5 text-[13px] text-ink-soft">{CHARGE_PAYMENT_METHODS[c.payment_method]}</td>
                    <td className="tabular px-3 py-2.5 text-[12px] text-ink-muted">{c.reference ?? '—'}</td>
                    <td className="tabular px-5 py-2.5 text-right text-[14px] font-medium text-ink">{money(c.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-surface-muted">
                  <td colSpan={5} className="px-5 py-3 text-[13px] font-semibold text-ink">
                    Total des sorties
                  </td>
                  <td className="tabular px-5 py-3 text-right text-[14px] font-semibold text-gold-700">{money(totalExpense)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
