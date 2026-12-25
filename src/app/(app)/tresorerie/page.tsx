'use client';

import { ArrowRightLeft, Banknote, Landmark, Pencil, Plus, Scale, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { TransferModal } from '@/components/treasury/TransferModal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, StatCard } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/db/errors';
import {
  cancelCashTransfer,
  downloadTransferDocument,
  getTreasuryBalances,
  listCashTransferEvents,
  listCashTransfers,
  listTreasuryMovements,
  MOVEMENT_KINDS,
  TREASURY_ACCOUNTS,
} from '@/lib/db/treasury';
import { useAsync } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { fmt, formatCalendarDate, todayKey } from '@/lib/time';
import type { CashTransfer, TreasuryAccount, TreasuryMovementKind } from '@/lib/types';
import { cn } from '@/lib/utils';

type View = 'movements' | 'transfers';

export default function TreasuryPage() {
  const { settings, isAdmin } = useApp();
  const toast = useToast();
  const money = (n: number) => formatMoney(n, settings.currency_label);
  const [view, setView] = useState<View>('movements');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayKey());
  const [account, setAccount] = useState<TreasuryAccount | 'all'>('all');
  const [kind, setKind] = useState<TreasuryMovementKind | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<CashTransfer | null>(null);
  const [cancelling, setCancelling] = useState<CashTransfer | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [historyFor, setHistoryFor] = useState<CashTransfer | null>(null);
  const [busy, setBusy] = useState(false);

  const balances = useAsync(() => getTreasuryBalances(), []);
  const transfers = useAsync(() => listCashTransfers(), []);
  const movements = useAsync(
    () => listTreasuryMovements({ from: from || undefined, to: to || undefined, account, kind }),
    [from, to, account, kind]
  );
  const events = useAsync(
    () => (historyFor ? listCashTransferEvents(historyFor.id) : Promise.resolve([])),
    [historyFor?.id]
  );

  const filteredTransfers = useMemo(() => {
    return (transfers.data ?? []).filter((t) => {
      if (from && t.transferred_on < from) return false;
      if (to && t.transferred_on > to) return false;
      if (account !== 'all' && t.from_account !== account && t.to_account !== account) return false;
      if (kind !== 'all' && kind !== 'transfer') return false;
      return true;
    });
  }, [transfers.data, from, to, account, kind]);

  function reloadAll() {
    void balances.reload({ silent: true });
    void transfers.reload({ silent: true });
    void movements.reload({ silent: true });
  }

  async function openDocument(path: string) {
    try {
      const url = await downloadTransferDocument(path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error(e);
    }
  }

  async function confirmCancel() {
    if (!cancelling) return;
    setBusy(true);
    try {
      await cancelCashTransfer(cancelling.id, cancelReason);
      toast.success('Transfert annulé. L’historique est conservé.');
      setCancelling(null);
      setCancelReason('');
      reloadAll();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const b = balances.data;
  const loading = balances.loading || transfers.loading || movements.loading;
  const error = balances.error ?? transfers.error ?? movements.error;

  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title="Trésorerie"
        description="Soldes de caisse, de banque et des fonds détenus par Fouad. Un transfert ne modifie ni le chiffre d’affaires, ni les charges, ni le résultat net, ni la trésorerie globale."
        actions={
          isAdmin ? (
            <Button icon={Plus} onClick={() => setCreating(true)}>
              Nouveau transfert
            </Button>
          ) : null
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Banknote} tone="gold" label="Caisse espèces" value={<span className="text-[20px]">{money(b?.cash_balance ?? 0)}</span>} />
        <StatCard
          icon={Landmark}
          label="Solde bancaire"
          value={<span className="text-[20px]">{money(b?.bank_balance ?? 0)}</span>}
        />
        <StatCard
          icon={Wallet}
          tone="muted"
          label="Fonds détenus par Fouad"
          value={<span className="text-[20px]">{money(b?.fouad_balance ?? 0)}</span>}
          hint="Propriété du centre · inclus dans la trésorerie globale"
        />
        <StatCard
          icon={Scale}
          tone="success"
          label="Trésorerie globale"
          value={<span className="text-[20px]">{money(b?.total_balance ?? 0)}</span>}
          hint="Caisse + banque + Fouad · inchangée par un transfert"
        />
      </div>

      <Card className="mb-6">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Du">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Au">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Compte">
            <Select value={account} onChange={(e) => setAccount(e.target.value as TreasuryAccount | 'all')}>
              <option value="all">Tous les comptes</option>
              {(Object.keys(TREASURY_ACCOUNTS) as TreasuryAccount[]).map((k) => (
                <option key={k} value={k}>
                  {TREASURY_ACCOUNTS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type de mouvement">
            <Select value={kind} onChange={(e) => setKind(e.target.value as TreasuryMovementKind | 'all')}>
              <option value="all">Tous les types</option>
              {(Object.keys(MOVEMENT_KINDS) as TreasuryMovementKind[]).map((k) => (
                <option key={k} value={k}>
                  {MOVEMENT_KINDS[k]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <Card padded={false} className="overflow-x-clip">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between">
          <Segmented
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'movements', label: 'Mouvements', count: movements.data?.length ?? 0 },
              { value: 'transfers', label: 'Transferts', count: filteredTransfers.length },
            ]}
          />
        </div>

        {error ? (
          <div className="p-5">
            <Alert tone="error">{errorMessage(error)}</Alert>
          </div>
        ) : loading ? (
          <PageLoader />
        ) : view === 'movements' ? (
          (movements.data ?? []).length === 0 ? (
            <EmptyState icon={ArrowRightLeft} title="Aucun mouvement" description="Aucun mouvement ne correspond aux filtres." />
          ) : (
            <div className="overflow-x-auto overflow-y-clip">
              <table className="w-full min-w-[760px] text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    <th className="px-5 py-3">Date</th>
                    <th className="px-3 py-3">Compte</th>
                    <th className="px-3 py-3">Type</th>
                    <th className="px-3 py-3">Référence</th>
                    <th className="px-3 py-3 text-right">Entrée</th>
                    <th className="px-5 py-3 text-right">Sortie</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(movements.data ?? []).map((m) => (
                    <tr key={m.id} className={cn(m.status === 'cancelled' && 'text-ink-muted line-through')}>
                      <td className="tabular px-5 py-2.5 text-[13px]">{formatCalendarDate(m.moved_on, 'dd/MM/yyyy')}</td>
                      <td className="px-3 py-2.5 text-[13px]">{TREASURY_ACCOUNTS[m.account]}</td>
                      <td className="px-3 py-2.5 text-[13px]">
                        {MOVEMENT_KINDS[m.kind]}
                        {m.comment && <span className="text-ink-muted"> · {m.comment}</span>}
                      </td>
                      <td className="tabular px-3 py-2.5 text-[12px] text-ink-muted">{m.reference ?? '—'}</td>
                      <td className="tabular px-3 py-2.5 text-right text-[13px] text-success">
                        {m.amount_in ? money(m.amount_in) : '—'}
                      </td>
                      <td className="tabular px-5 py-2.5 text-right text-[13px] text-gold-700">
                        {m.amount_out ? money(m.amount_out) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredTransfers.length === 0 ? (
          <EmptyState icon={ArrowRightLeft} title="Aucun transfert" description="Aucun transfert interne enregistré." />
        ) : (
          <div className="overflow-x-auto overflow-y-clip">
            <table className="w-full min-w-[860px] text-left">
              <thead>
                <tr className="border-b border-line bg-surface-muted text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-3 py-3">De → vers</th>
                  <th className="px-3 py-3">Référence</th>
                  <th className="px-3 py-3">Statut</th>
                  <th className="px-3 py-3 text-right">Montant</th>
                  <th className="sticky right-0 bg-surface-muted px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredTransfers.map((t) => (
                  <tr key={t.id}>
                    <td className="tabular px-5 py-2.5 text-[13px] text-ink-soft">{formatCalendarDate(t.transferred_on, 'dd/MM/yyyy')}</td>
                    <td className="px-3 py-2.5 text-[13px] text-ink">
                      {TREASURY_ACCOUNTS[t.from_account]} → {TREASURY_ACCOUNTS[t.to_account]}
                      {t.comment && <span className="text-ink-muted"> · {t.comment}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-[12px] text-ink-muted">
                      {t.reference ?? '—'}
                      {t.document_path && (
                        <button
                          type="button"
                          className="ml-2 text-navy hover:underline"
                          onClick={() => void openDocument(t.document_path!)}
                        >
                          Pièce
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {t.status === 'cancelled' ? <Badge tone="danger">Annulé</Badge> : <Badge tone="success">Comptabilisé</Badge>}
                    </td>
                    <td className="tabular px-3 py-2.5 text-right text-[14px] font-medium">{money(t.amount)}</td>
                    <td className="sticky right-0 bg-surface px-5 py-2.5 text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setHistoryFor(t)}>
                          Historique
                        </Button>
                        {isAdmin && t.status === 'posted' && (
                          <>
                            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(t)}>
                              Modifier
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setCancelling(t)}>
                              Annuler
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <TransferModal
        open={creating || Boolean(editing)}
        transfer={editing}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          toast.success(editing ? 'Transfert modifié.' : 'Transfert enregistré.');
          reloadAll();
        }}
      />

      <ConfirmDialog
        open={Boolean(cancelling)}
        title="Annuler ce transfert ?"
        message={
          <div className="space-y-3">
            <p>Le transfert restera visible dans l’historique. Les soldes des comptes seront rétablis.</p>
            <Field label="Motif" required>
              <Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </Field>
          </div>
        }
        confirmLabel="Confirmer l’annulation"
        loading={busy}
        onConfirm={() => void confirmCancel()}
        onCancel={() => {
          setCancelling(null);
          setCancelReason('');
        }}
      />

      {historyFor && (
        <Card className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-ink">Historique du transfert</h2>
            <Button size="sm" variant="ghost" onClick={() => setHistoryFor(null)}>
              Fermer
            </Button>
          </div>
          {events.loading ? (
            <PageLoader />
          ) : (events.data ?? []).length === 0 ? (
            <p className="text-[13px] text-ink-muted">Aucun événement.</p>
          ) : (
            <ul className="divide-y divide-line">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="py-2 text-[13px] text-ink-soft">
                  <span className="font-medium text-ink">{e.actor_name ?? 'Système'}</span> · {e.action} ·{' '}
                  {fmt(e.occurred_at, 'dd/MM/yyyy HH:mm')}
                  {e.old_values && (
                    <pre className="mt-1 overflow-x-auto rounded bg-surface-muted p-2 text-[11px] text-ink-muted">
                      {JSON.stringify({ avant: e.old_values, apres: e.new_values }, null, 2)}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
