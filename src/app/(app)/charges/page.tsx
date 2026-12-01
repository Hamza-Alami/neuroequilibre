'use client';

import {
  Banknote,
  CreditCard,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { ChargeModal } from '@/components/charges/ChargeModal';
import { ExportButtons } from '@/components/reports/ExportButtons';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, StatCard } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { useToast } from '@/components/ui/Toast';
import {
  CHARGE_PAYMENT_METHODS,
  deleteCharge,
  listChargesBetween,
} from '@/lib/db/charges';
import { errorMessage } from '@/lib/db/errors';
import { useAsync } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { PERIOD_PRESETS, periodLabel, presetRange, type PeriodPreset } from '@/lib/periods';
import { formatCalendarDate, todayKey } from '@/lib/time';
import type { Charge, ChargePaymentMethod } from '@/lib/types';
import { cn, normalizeSearch } from '@/lib/utils';

type MethodFilter = 'all' | ChargePaymentMethod;

const METHOD_BADGE_TONE: Record<ChargePaymentMethod, 'gold' | 'navy' | 'info'> = {
  caisse: 'gold',
  carte_bancaire: 'navy',
  application_bancaire: 'info',
};

function shareText(part: number, total: number, count: number) {
  const countLabel = `${count} sortie${count > 1 ? 's' : ''}`;
  if (total <= 0) return countLabel;
  return `${countLabel} · ${Math.round((part / total) * 100)} %`;
}

export default function ChargesPage() {
  const { settings } = useApp();
  const toast = useToast();
  const currency = settings.currency_label;
  const money = (n: number) => formatMoney(n, currency);
  const today = todayKey();

  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const [custom, setCustom] = useState(() => presetRange('this_month', today));
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [query, setQuery] = useState('');

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Charge | null>(null);
  const [toDelete, setToDelete] = useState<Charge | null>(null);
  const [deleting, setDeleting] = useState(false);

  const range = preset === 'custom' ? custom : presetRange(preset, today);
  const validRange = Boolean(range.from && range.to && range.from <= range.to);
  const label = validRange ? periodLabel(range.from, range.to) : '';

  const charges = useAsync(
    () => (validRange ? listChargesBetween(range.from, range.to) : Promise.resolve([])),
    [range.from, range.to, validRange]
  );

  const periodList = useMemo(() => charges.data ?? [], [charges.data]);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(periodList.map((c) => c.category).filter((c): c is string => Boolean(c)))
      ).sort((a, b) => a.localeCompare(b, 'fr')),
    [periodList]
  );

  const activeCategoryFilter =
    categoryFilter && categories.includes(categoryFilter) ? categoryFilter : '';

  const searchedList = useMemo(() => {
    const q = normalizeSearch(query);
    return periodList.filter((c) => {
      if (activeCategoryFilter && c.category !== activeCategoryFilter) return false;
      if (!q) return true;
      return normalizeSearch(
        `${c.label} ${c.category ?? ''} ${c.reference ?? ''} ${c.notes ?? ''} ${CHARGE_PAYMENT_METHODS[c.payment_method]}`
      ).includes(q);
    });
  }, [periodList, activeCategoryFilter, query]);

  const breakdown = useMemo(() => {
    const sums: Record<ChargePaymentMethod, { amount: number; count: number }> = {
      caisse: { amount: 0, count: 0 },
      carte_bancaire: { amount: 0, count: 0 },
      application_bancaire: { amount: 0, count: 0 },
    };
    let total = 0;
    for (const c of searchedList) {
      total += c.amount;
      sums[c.payment_method].amount += c.amount;
      sums[c.payment_method].count += 1;
    }
    return { total, count: searchedList.length, byMethod: sums };
  }, [searchedList]);

  const rows = useMemo(
    () =>
      methodFilter === 'all'
        ? searchedList
        : searchedList.filter((c) => c.payment_method === methodFilter),
    [searchedList, methodFilter]
  );

  const displayedTotal = useMemo(() => rows.reduce((s, c) => s + c.amount, 0), [rows]);
  const hasFilters = Boolean(query || activeCategoryFilter || methodFilter !== 'all');

  function resetFilters() {
    setQuery('');
    setCategoryFilter('');
    setMethodFilter('all');
  }

  function toggleMethod(method: ChargePaymentMethod) {
    setMethodFilter((prev) => (prev === method ? 'all' : method));
  }

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await deleteCharge(toDelete.id);
      toast.success('Charge supprimée.');
      setToDelete(null);
      await charges.reload({ silent: true });
    } catch (e) {
      toast.error(e);
    } finally {
      setDeleting(false);
    }
  }

  function buildExport() {
    const subtitleParts = [label ? label[0].toUpperCase() + label.slice(1) : ''];
    if (methodFilter !== 'all') subtitleParts.push(CHARGE_PAYMENT_METHODS[methodFilter]);
    if (activeCategoryFilter) subtitleParts.push(activeCategoryFilter);
    return {
      centreName: settings.centre_name,
      title: 'Charges du centre',
      subtitle: subtitleParts.filter(Boolean).join(' · '),
      fileBase: `charges-${range.from}_${range.to}`,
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
        `Total : ${money(displayedTotal)}`,
        `Caisse : ${money(breakdown.byMethod.caisse.amount)}`,
        `Carte bancaire : ${money(breakdown.byMethod.carte_bancaire.amount)}`,
        `Application bancaire : ${money(breakdown.byMethod.application_bancaire.amount)}`,
      ],
      footer: ['Total', '', '', '', '', '', money(displayedTotal)],
    };
  }

  return (
    <>
      <PageHeader
        eyebrow="Trésorerie"
        title="Charges"
        description="Suivez les sorties du centre par mode de règlement : caisse, carte bancaire et application bancaire."
        actions={
          <Button icon={Plus} onClick={() => setAdding(true)}>
            Nouvelle charge
          </Button>
        }
      />

      <Card className="mb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end">
          <Field label="Période" className="md:w-56">
            <Select
              value={preset}
              onChange={(e) => {
                const next = e.target.value as PeriodPreset;
                if (next === 'custom') setCustom(range);
                setPreset(next);
              }}
            >
              {PERIOD_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
          {preset === 'custom' ? (
            <>
              <Field label="Du" className="md:w-44">
                <Input
                  type="date"
                  value={custom.from}
                  onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                />
              </Field>
              <Field label="Au" className="md:w-44">
                <Input
                  type="date"
                  value={custom.to}
                  onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                />
              </Field>
            </>
          ) : (
            <p className="pb-2.5 text-[14px] text-ink-soft">{label}</p>
          )}
        </div>
        {!validRange && (
          <Alert tone="warning" className="mt-4">
            La date de fin doit être postérieure à la date de début.
          </Alert>
        )}
      </Card>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => setMethodFilter('all')}
          className={cn(
            'rounded-2xl text-left transition-shadow [&>div]:h-full',
            methodFilter === 'all' ? 'ring-2 ring-navy/25' : 'hover:shadow-card'
          )}
        >
          <StatCard
            icon={Wallet}
            tone="navy"
            label={
              methodFilter === 'all'
                ? 'Total des charges'
                : `Total · ${CHARGE_PAYMENT_METHODS[methodFilter]}`
            }
            value={<span className="text-[20px]">{money(displayedTotal)}</span>}
            hint={
              methodFilter === 'all'
                ? `${breakdown.count} sortie${breakdown.count > 1 ? 's' : ''} sur la période`
                : `Sur ${money(breakdown.total)} au total`
            }
          />
        </button>

        <button
          type="button"
          onClick={() => toggleMethod('caisse')}
          className={cn(
            'rounded-2xl text-left transition-shadow [&>div]:h-full',
            methodFilter === 'caisse' ? 'ring-2 ring-gold/50' : 'hover:shadow-card'
          )}
        >
          <StatCard
            icon={Banknote}
            tone="gold"
            label="Caisse"
            value={<span className="text-[20px]">{money(breakdown.byMethod.caisse.amount)}</span>}
            hint={shareText(
              breakdown.byMethod.caisse.amount,
              breakdown.total,
              breakdown.byMethod.caisse.count
            )}
          />
        </button>

        <button
          type="button"
          onClick={() => toggleMethod('carte_bancaire')}
          className={cn(
            'rounded-2xl text-left transition-shadow [&>div]:h-full',
            methodFilter === 'carte_bancaire' ? 'ring-2 ring-navy/35' : 'hover:shadow-card'
          )}
        >
          <StatCard
            icon={CreditCard}
            tone="success"
            label="Carte bancaire"
            value={
              <span className="text-[20px]">
                {money(breakdown.byMethod.carte_bancaire.amount)}
              </span>
            }
            hint={shareText(
              breakdown.byMethod.carte_bancaire.amount,
              breakdown.total,
              breakdown.byMethod.carte_bancaire.count
            )}
          />
        </button>

        <button
          type="button"
          onClick={() => toggleMethod('application_bancaire')}
          className={cn(
            'rounded-2xl text-left transition-shadow [&>div]:h-full',
            methodFilter === 'application_bancaire' ? 'ring-2 ring-info/40' : 'hover:shadow-card'
          )}
        >
          <StatCard
            icon={Smartphone}
            tone="muted"
            label="Application bancaire"
            value={
              <span className="text-[20px]">
                {money(breakdown.byMethod.application_bancaire.amount)}
              </span>
            }
            hint={shareText(
              breakdown.byMethod.application_bancaire.amount,
              breakdown.total,
              breakdown.byMethod.application_bancaire.count
            )}
          />
        </button>
      </div>

      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Libellé, catégorie, référence, note…"
                  className="pl-9"
                />
              </div>
              {categories.length > 0 && (
                <Select
                  value={activeCategoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-9 text-[13px] sm:w-48"
                >
                  <option value="">Toutes les catégories</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <ExportButtons build={buildExport} disabled={!validRange || charges.loading} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="overflow-x-auto">
              <Segmented
                size="sm"
                value={methodFilter}
                onChange={setMethodFilter}
                options={[
                  { value: 'all', label: 'Tous', count: breakdown.count },
                  { value: 'caisse', label: 'Caisse', count: breakdown.byMethod.caisse.count },
                  {
                    value: 'carte_bancaire',
                    label: 'Carte bancaire',
                    count: breakdown.byMethod.carte_bancaire.count,
                  },
                  {
                    value: 'application_bancaire',
                    label: 'Application bancaire',
                    count: breakdown.byMethod.application_bancaire.count,
                  },
                ]}
              />
            </div>
            {hasFilters && (
              <Button size="sm" variant="ghost" icon={RotateCcw} onClick={resetFilters}>
                Réinitialiser
              </Button>
            )}
          </div>
        </div>

        {charges.error ? (
          <div className="p-5">
            <Alert tone="error">{errorMessage(charges.error)}</Alert>
          </div>
        ) : charges.loading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title={hasFilters ? 'Aucune charge correspondante' : 'Aucune charge sur cette période'}
            description={
              hasFilters
                ? 'Modifiez la recherche ou les filtres pour afficher les sorties.'
                : 'Enregistrez une première sortie du centre (caisse, carte bancaire ou application bancaire).'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" icon={RotateCcw} onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              ) : (
                <Button icon={Plus} onClick={() => setAdding(true)}>
                  Nouvelle charge
                </Button>
              )
            }
          />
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
                  <th className="px-3 py-3 text-right">Montant</th>
                  <th className="w-24 px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-muted/60">
                    <td className="tabular whitespace-nowrap px-5 py-3 text-[13px] text-ink-soft">
                      {formatCalendarDate(c.spent_on, 'dd/MM/yyyy')}
                    </td>
                    <td className="px-3 py-3">
                      <p className="text-[14px] font-medium text-ink">{c.label}</p>
                      {c.notes && (
                        <p className="mt-0.5 max-w-md truncate text-[12px] text-ink-muted" title={c.notes}>
                          {c.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-[13px] text-ink-soft">
                      {c.category ? (
                        <Badge tone="neutral">{c.category}</Badge>
                      ) : (
                        <span className="text-ink-muted/60">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={METHOD_BADGE_TONE[c.payment_method]} dot>
                        {CHARGE_PAYMENT_METHODS[c.payment_method]}
                      </Badge>
                    </td>
                    <td className="tabular px-3 py-3 text-[13px] text-ink-soft">
                      {c.reference ?? <span className="text-ink-muted/60">—</span>}
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3 text-right text-[14px] font-medium text-ink">
                      {money(c.amount)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Pencil}
                          title="Modifier"
                          onClick={() => setEditing(c)}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Trash2}
                          title="Supprimer"
                          onClick={() => setToDelete(c)}
                          className="text-ink-muted hover:bg-danger-50 hover:text-danger"
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-surface-muted">
                  <td colSpan={5} className="px-5 py-3 text-[13px] font-semibold text-ink">
                    Total ({rows.length} sortie{rows.length > 1 ? 's' : ''})
                  </td>
                  <td className="tabular whitespace-nowrap px-3 py-3 text-right text-[14px] font-semibold text-navy">
                    {money(displayedTotal)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <ChargeModal
        open={adding || Boolean(editing)}
        charge={editing}
        existingCategories={categories}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        onSaved={() => charges.reload({ silent: true })}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Supprimer cette charge ?"
        message={
          toDelete
            ? `« ${toDelete.label} » (${money(toDelete.amount)} · ${CHARGE_PAYMENT_METHODS[toDelete.payment_method]} · ${formatCalendarDate(toDelete.spent_on, 'dd/MM/yyyy')}) sera définitivement supprimée.`
            : ''
        }
        confirmLabel="Supprimer"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}
