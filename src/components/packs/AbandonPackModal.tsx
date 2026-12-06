'use client';

import { useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { abandonClientPack, availableSessions } from '@/lib/db/packs';
import { errorMessage } from '@/lib/db/errors';
import { formatMoney, parseAmount } from '@/lib/money';
import { formatCalendarDate, todayKey } from '@/lib/time';
import type { ClientPack, Invoice } from '@/lib/types';

export function AbandonPackModal({
  pack,
  activeInvoice,
  onClose,
  onSaved,
}: {
  pack: ClientPack | null;
  activeInvoice: Invoice | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { settings } = useApp();
  const toast = useToast();
  const currency = settings.currency_label;
  const [waived, setWaived] = useState('');
  const [reason, setReason] = useState('');
  const [waivedOn, setWaivedOn] = useState(todayKey());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  if ((pack?.id ?? null) !== openedFor) {
    setOpenedFor(pack?.id ?? null);
    if (pack) {
      setWaived(pack.remaining_amount > 0 ? String(pack.remaining_amount) : '0');
      setReason('');
      setWaivedOn(todayKey());
      setError(null);
    }
  }

  async function submit() {
    if (!pack) return;
    const amount = parseAmount(waived);
    if (!Number.isFinite(amount) || amount < 0) return setError('Saisissez un montant renoncé valide.');
    if (amount > pack.remaining_amount) {
      return setError(`Le montant renoncé ne peut pas dépasser le solde (${formatMoney(pack.remaining_amount, currency)}).`);
    }
    if (amount === 0 && pack.remaining_amount > 0) {
      return setError('Saisissez le montant à exclure des impayés, ou réglez d’abord le pack.');
    }
    if (!reason.trim()) return setError('Indiquez le motif de l’abandon.');
    if (!waivedOn || waivedOn > todayKey()) return setError('La date de renonciation ne peut pas être dans le futur.');

    setSaving(true);
    setError(null);
    try {
      await abandonClientPack({
        clientPackId: pack.id,
        waivedAmount: amount,
        reason: reason.trim(),
        waivedOn,
      });
      toast.success(
        amount > 0
          ? `Pack abandonné · renonciation de ${formatMoney(amount, currency)}.`
          : 'Pack abandonné · séances restantes gelées.'
      );
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const available = pack ? availableSessions(pack) : 0;

  return (
    <Modal
      open={Boolean(pack)}
      onClose={onClose}
      size="sm"
      title="Abandonner le pack"
      description={pack ? `${pack.pack_name} · vendu le ${formatCalendarDate(pack.sold_on)}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button variant="danger" onClick={submit} loading={saving}>
            Confirmer l’abandon
          </Button>
        </>
      }
    >
      {pack && (
        <div className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Alert tone="warning">
            Les séances restantes deviennent inutilisables. L’historique du pack, des séances et des
            règlements est conservé. La renonciation est enregistrée séparément du CA encaissé.
          </Alert>
          {activeInvoice && (
            <Alert tone="info">
              Facture {activeInvoice.number} déjà émise : elle reste inchangée (document figé). Seul le
              solde impayé du pack sera clôturé via la renonciation.
            </Alert>
          )}
          <dl className="grid gap-2 rounded-[10px] border border-line bg-surface-muted/40 px-4 py-3 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Séances consommées</dt>
              <dd className="tabular font-medium text-ink">
                {pack.used_sessions} effectuée{pack.used_sessions > 1 ? 's' : ''}
                {pack.booked_sessions > pack.used_sessions
                  ? ` · ${pack.booked_sessions - pack.used_sessions} réservée${pack.booked_sessions - pack.used_sessions > 1 ? 's' : ''}`
                  : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Séances restantes (disponibles)</dt>
              <dd className="tabular font-medium text-ink">{available}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Paiements reçus</dt>
              <dd className="tabular font-medium text-success">{formatMoney(pack.paid_amount, currency)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Solde restant</dt>
              <dd className={`tabular font-medium ${pack.remaining_amount > 0 ? 'text-gold-700' : 'text-ink'}`}>
                {formatMoney(pack.remaining_amount, currency)}
              </dd>
            </div>
          </dl>
          <Field label={`Montant renoncé (${currency})`} required hint="Exclu des impayés et des relances. 0 si le pack est déjà soldé.">
            <Input
              inputMode="decimal"
              value={waived}
              onChange={(e) => setWaived(e.target.value)}
              className="tabular"
              disabled={pack.remaining_amount <= 0}
            />
          </Field>
          <Field label="Date de renonciation" required>
            <Input type="date" value={waivedOn} max={todayKey()} onChange={(e) => setWaivedOn(e.target.value)} />
          </Field>
          <Field label="Motif" required>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Ex. client interrompt le suivi, déménagement…"
            />
          </Field>
        </div>
      )}
    </Modal>
  );
}
