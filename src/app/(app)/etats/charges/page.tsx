'use client';

import { Banknote, CreditCard, Receipt, Smartphone, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { ExportButtons } from '@/components/reports/ExportButtons';
import { PeriodCard, usePeriodFilter } from '@/components/reports/PeriodFilter';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Select } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { CHARGE_PAYMENT_METHODS, listChargesBetween } from '@/lib/db/charges';
import { errorMessage } from '@/lib/db/errors';
import { useAsync } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { monthsBetween } from '@/lib/periods';
import { formatCalendarDate } from '@/lib/time';
import type { ChargePaymentMethod } from '@/lib/types';

type MethodFilter = 'all' | ChargePaymentMethod;

const METHOD_TONE: Record<ChargePaymentMethod, 'gold' | 'navy' | 'info'> = {
  caisse: 'gold',
  carte_bancaire: 'navy',
  application_bancaire: 'info',
};

function share(part: number, total: number, count: number) {
  const countLabel = `${count} sortie${count > 1 ? 's' : ''}`;
  return total > 0 ? `${countLabel} · ${Math.round((part / total) * 100)} %` : countLabel;
}

export default function ChargesReportPage() {
  const { settings } = useApp();
  const money = (n: number) => formatMoney(n, settings.currency_label);
  const filter = usePeriodFilter();
  const { period } = filter;

  const [method, setMethod] = useState<MethodFilter>('all');
  const [category, setCategory] = useState('');

  const charges = useAsync(
    () => (period.valid ? listChargesBetween(period.from, period.to) : Promise.resolve([])),
    [period.from, period.to, period.valid]
  );
  const periodList = useMemo(() => charges.data ?? [], [charges.data]);

  const categories = useMemo(
    () =>
      Array.from(new Set(periodList.map((c) => c.category).filter((c): c is string => Boolean(c)))).sort((a, b) =>
        a.localeCompare(b, 'fr')
      ),
    [periodList]
  );
  const activeCategory = category && categories.includes(category) ? category : '';

  const categoryList = useMemo(
    () => (activeCategory ? periodList.filter((c) => c.category === activeCategory) : periodList),
    [periodList, activeCategory]
  );

  const totals = useMemo(() => {
    const byMethod: Record<ChargePaymentMethod, { amount: number; count: number }> = {
      caisse: { amount: 0, count: 0 },
      carte_bancaire: { amount: 0, count: 0 },
      application_bancaire: { amount: 0, count: 0 },
    };
    let total = 0;
    for (const c of categoryList) {
      total += c.amount;
      byMethod[c.payment_method].amount += c.amount;
      byMethod[c.payment_method].count += 1;
    }
    return { total, count: categoryList.length, byMethod };
  }, [categoryList]);

  const rows = useMemo(
    () => (method === 'all' ? categoryList : categoryList.filter((c) => c.payment_method === method)),
    [categoryList, method]
  );
  const rowsTotal = rows.reduce((s, c) => s + c.amount, 0);

  const months = useMemo(() => {
    if (!period.valid) return [];
    const keys = monthsBetween(period.from, period.to);
    if (keys.length < 2 || keys.length > 24) return [];
    return keys.map((m) => {
      const list = categoryList.filter((c) => c.spent_on.startsWith(m));
      const sum = (k: ChargePaymentMethod) => list.filter((c) => c.payment_method === k).reduce((s, c) => s + c.amount, 0);
      return {
        month: m,
        total: list.reduce((s, c) => s + c.amount, 0),
        caisse: sum('caisse'),
        carte: sum('carte_bancaire'),
        app: sum('application_bancaire'),
      };
    });
  }, [period.valid, period.from, period.to, categoryList]);
  const maxMonth = Math.max(1, ...months.map((m) => m.total));

  function buildExport() {
    const subtitle = [period.label[0]?.toUpperCase() + period.label.slice(1), method !== 'all' ? CHARGE_PAYMENT_METHODS[method] : '', activeCategory]
      .filter(Boolean)
      .join(' · ');
    return {
      centreName: settings.centre_name,
      title: 'Charges du centre',
      subtitle,
      fileBase: `etat-charges-${period.from}_${period.to}`,
      orientation: 'landscape' as const,
      columns: [
        { header: 'Date', width: 24 },
        { header: 'Libellé' },
        { header: 'Catégorie', width: 34 },
        { header: 'Type de sortie', width: 36 },
        { header: 'Référence', width: 30 },
        { header: 'Notes' },
        { header: 'Montant', width: 34, align: 'right' as const },
      ],
      rows: rows.map((c) => [
        formatCalendarDate(c.spent_on, 'dd/MM/yyyy'),
        c.label,
        c.category ?? '',
        CHARGE_PAYMENT_METHODS[c.payment_method],
        c.reference ?? '',
        c.notes ?? '',
        money(c.amount),
      ]),
      summary: [
        `${rows.length} sortie(s)`,
        `Total : ${money(rowsTotal)}`,
        `Caisse : ${money(totals.byMethod.caisse.amount)}`,
        `Carte bancaire : ${money(totals.byMethod.carte_bancaire.amount)}`,
        `Application bancaire : ${money(totals.byMethod.application_bancaire.amount)}`,
      ],
      footer: ['Total', '', '', '', '', '', money(rowsTotal)],
    };
  }

  return (
    <>
      <PeriodCard filter={filter} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Wallet}
          label="Total des charges"
          value={<span className="text-[20px]">{money(totals.total)}</span>}
          hint={`${totals.count} sortie${totals.count > 1 ? 's' : ''} sur la période`}
        />
        <StatCard
          icon={Banknote}
          tone="gold"
          label="Caisse"
          value={<span className="text-[20px]">{money(totals.byMethod.caisse.amount)}</span>}
          hint={share(totals.byMethod.caisse.amount, totals.total, totals.byMethod.caisse.count)}
        />
        <StatCard
          icon={CreditCard}
          tone="success"
          label="Carte bancaire"
          value={<span className="text-[20px]">{money(totals.byMethod.carte_bancaire.amount)}</span>}
          hint={share(totals.byMethod.carte_bancaire.amount, totals.total, totals.byMethod.carte_bancaire.count)}
        />
        <StatCard
          icon={Smartphone}
          tone="muted"
          label="Application bancaire"
          value={<span className="text-[20px]">{money(totals.byMethod.application_bancaire.amount)}</span>}
          hint={share(totals.byMethod.application_bancaire.amount, totals.total, totals.byMethod.application_bancaire.count)}
        />
      </div>

      {months.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Évolution mensuelle" description="Total des sorties du mois, avec le détail par type de sortie." />
          <div className="space-y-3">
            {months.map((m) => (
              <div key={m.month} className="grid grid-cols-[110px_1fr] items-center gap-4 text-[13px]">
                <span className="capitalize text-ink-soft">{formatCalendarDate(`${m.month}-01`, 'MMM yyyy')}</span>
                <div className="flex items-center gap-2">
                  <div className="h-2 rounded-full bg-navy" style={{ width: `${(m.total / maxMonth) * 100}%`, minWidth: m.total ? 4 : 0 }} />
                  <span className="tabular text-[12px] text-ink-muted">
                    {money(m.total)}
                    {m.total > 0 && (
                      <span>
                        {' '}
                        · caisse {money(m.caisse)} · carte {money(m.carte)} · appli {money(m.app)}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Segmented
              size="sm"
              value={method}
              onChange={setMethod}
              options={[
                { value: 'all', label: 'Toutes', count: totals.count },
                { value: 'caisse', label: 'Caisse', count: totals.byMethod.caisse.count },
                { value: 'carte_bancaire', label: 'Carte bancaire', count: totals.byMethod.carte_bancaire.count },
                { value: 'application_bancaire', label: 'Application bancaire', count: totals.byMethod.application_bancaire.count },
              ]}
            />
            {categories.length > 0 && (
              <Select value={activeCategory} onChange={(e) => setCategory(e.target.value)} className="h-9 text-[13px] sm:w-48">
                <option value="">Toutes les catégories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <ExportButtons build={buildExport} disabled={!period.valid || charges.loading} />
        </div>

        {charges.error ? (
          <div className="p-5">
            <Alert tone="error">{errorMessage(charges.error)}</Alert>
          </div>
        ) : charges.loading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <EmptyState icon={Receipt} title="Aucune charge" description="Aucune sortie enregistrée sur cette période avec ces filtres." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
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
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td className="tabular px-5 py-2.5 text-[13px] text-ink-soft">{formatCalendarDate(c.spent_on, 'dd/MM/yyyy')}</td>
                    <td className="px-3 py-2.5 text-[14px] font-medium text-ink">
                      {c.label}
                      {c.notes && <span className="ml-2 text-[12px] font-normal text-ink-muted">{c.notes}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-[13px] text-ink-soft">{c.category ?? <span className="text-ink-muted/60">—</span>}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={METHOD_TONE[c.payment_method]} dot>
                        {CHARGE_PAYMENT_METHODS[c.payment_method]}
                      </Badge>
                    </td>
                    <td className="tabular px-3 py-2.5 text-[12px] text-ink-muted">{c.reference ?? '—'}</td>
                    <td className="tabular px-5 py-2.5 text-right text-[14px] font-medium text-ink">{money(c.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-surface-muted">
                  <td colSpan={5} className="px-5 py-3 text-[13px] font-semibold text-ink">
                    Total des charges
                  </td>
                  <td className="tabular px-5 py-3 text-right text-[14px] font-semibold text-navy">{money(rowsTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
