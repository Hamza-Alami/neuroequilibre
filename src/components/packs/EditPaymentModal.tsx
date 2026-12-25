'use client';

import { useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/db/errors';
import { PAYMENT_METHODS, updatePayment } from '@/lib/db/packs';
import { formatMoney, parseAmount } from '@/lib/money';
import { formatCalendarDate, todayKey } from '@/lib/time';
import type { ClientPack, PackPayment, PaymentMethod } from '@/lib/types';

export function EditPaymentModal({
  pack,
  payment,
  onClose,
  onSaved,
}: {
  pack: ClientPack | null;
  payment: PackPayment | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { settings } = useApp();
  const toast = useToast();
  const currency = settings.currency_label;
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(todayKey());
  const [method, setMethod] = useState<PaymentMethod>('especes');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  const open = Boolean(pack && payment);
  const maxAmount = pack && payment ? pack.remaining_amount + payment.amount : 0;

  if ((payment?.id ?? null) !== openedFor) {
    setOpenedFor(payment?.id ?? null);
    if (payment) {
      setAmount(String(payment.amount));
      setPaidOn(payment.paid_on);
      setMethod(payment.method);
      setReference(payment.reference ?? '');
      setNote(payment.note ?? '');
      setError(null);
      setConfirmOpen(false);
    }
  }

  function validate() {
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Saisissez un montant valide.');
      return null;
    }
    if (value > maxAmount) {
      setError(`Le montant dépasse le maximum autorisé (${formatMoney(maxAmount, currency)}).`);
      return null;
    }
    if (!paidOn || paidOn > todayKey()) {
      setError('La date de règlement ne peut pas être dans le futur.');
      return null;
    }
    setError(null);
    return value;
  }

  async function save() {
    if (!payment) return;
    const value = validate();
    if (value === null) {
      setConfirmOpen(false);
      return;
    }
    setSaving(true);
    try {
      await updatePayment({
        id: payment.id,
        amount: value,
        paidOn,
        method,
        note,
        reference,
      });
      toast.success(`Règlement ${payment.receipt_number} modifié.`);
      setConfirmOpen(false);
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="sm"
        title="Modifier le règlement"
        description={
          payment && pack
            ? `${payment.receipt_number} · ${pack.pack_name} · le pack et le nombre de séances restent inchangés`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                if (validate() !== null) setConfirmOpen(true);
              }}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label={`Montant (${currency})`} required>
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="tabular" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date du règlement" required>
              <Input type="date" max={todayKey()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </Field>
            <Field label="Mode de règlement">
              <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Référence">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="N° de chèque, virement…" />
          </Field>
          <Field label="Commentaire">
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmOpen}
        title="Confirmer la modification ?"
        message={
          payment
            ? `Le règlement ${payment.receipt_number} du ${formatCalendarDate(payment.paid_on)} sera mis à jour. Le reçu conserve son numéro. Le solde client, la trésorerie et les états seront recalculés.`
            : ''
        }
        confirmLabel="Confirmer"
        tone="warning"
        loading={saving}
        onConfirm={() => void save()}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
