'use client';

import { Banknote, CreditCard, Smartphone } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import {
  CHARGE_CATEGORY_SUGGESTIONS,
  CHARGE_PAYMENT_METHOD_LIST,
  createCharge,
  updateCharge,
} from '@/lib/db/charges';
import { errorMessage } from '@/lib/db/errors';
import { parseAmount } from '@/lib/money';
import { todayKey } from '@/lib/time';
import type { Charge, ChargePaymentMethod } from '@/lib/types';
import { cn } from '@/lib/utils';

const METHOD_ICONS: Record<ChargePaymentMethod, ComponentType<{ className?: string }>> = {
  caisse: Banknote,
  carte_bancaire: CreditCard,
  application_bancaire: Smartphone,
};

export function ChargeModal({
  open,
  charge,
  existingCategories,
  onClose,
  onSaved,
}: {
  open: boolean;
  charge: Charge | null;
  existingCategories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { settings } = useApp();
  const toast = useToast();
  const currency = settings.currency_label;

  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [spentOn, setSpentOn] = useState(todayKey());
  const [paymentMethod, setPaymentMethod] = useState<ChargePaymentMethod>('caisse');
  const [category, setCategory] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [initFor, setInitFor] = useState<string | null>(null);

  const key = open ? (charge?.id ?? 'new') : null;
  if (key !== initFor) {
    setInitFor(key);
    if (open) {
      setLabel(charge?.label ?? '');
      setAmount(charge ? String(charge.amount) : '');
      setSpentOn(charge?.spent_on ?? todayKey());
      setPaymentMethod(charge?.payment_method ?? 'caisse');
      setCategory(charge?.category ?? '');
      setReference(charge?.reference ?? '');
      setNotes(charge?.notes ?? '');
      setError(null);
    }
  }

  const categoryOptions = Array.from(
    new Set([...existingCategories, ...CHARGE_CATEGORY_SUGGESTIONS])
  );

  async function submit() {
    if (saving) return;
    if (!label.trim()) return setError('Le libellé de la charge est requis.');
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) return setError('Saisissez un montant valide supérieur à 0.');
    if (!spentOn) return setError('La date est requise.');

    setSaving(true);
    setError(null);
    try {
      const payload = {
        spent_on: spentOn,
        label: label.trim(),
        amount: value,
        payment_method: paymentMethod,
        category: category.trim() || null,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      };
      if (charge) await updateCharge(charge.id, payload);
      else await createCharge(payload);
      toast.success(charge ? 'Charge mise à jour.' : 'Charge enregistrée.');
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={charge ? 'Modifier la charge' : 'Nouvelle charge'}
      description="Enregistrez une sortie du centre avec son mode de règlement."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button onClick={submit} loading={saving}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        {error && <Alert tone="error">{error}</Alert>}

        <Field label="Libellé / Description" required>
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ex. : Loyer du centre, achat fournitures, facture électricité…"
            autoFocus
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Montant (${currency})`} required>
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
              className="tabular"
            />
          </Field>
          <Field label="Date" required>
            <Input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
          </Field>
        </div>

        <Field label="Type de sortie" required>
          <div className="grid gap-2 sm:grid-cols-3">
            {CHARGE_PAYMENT_METHOD_LIST.map((m) => {
              const Icon = METHOD_ICONS[m.value];
              const active = paymentMethod === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPaymentMethod(m.value)}
                  className={cn(
                    'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors',
                    active
                      ? 'border-navy bg-navy-50/70 text-navy ring-1 ring-navy/20'
                      : 'border-line-strong bg-surface text-ink-soft hover:border-ink-muted/50 hover:bg-surface-muted'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-navy' : 'text-ink-muted')} />
                    <span className="text-[13px] font-medium leading-tight">{m.label}</span>
                  </div>
                  <span className="text-[11px] leading-snug text-ink-muted">{m.description}</span>
                </button>
              );
            })}
          </div>
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Catégorie" hint="Optionnelle (liste ou saisie libre).">
            <Input
              list="charge-categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Ex. : Loyer, Fournitures…"
            />
            <datalist id="charge-categories">
              {categoryOptions.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Référence" hint="N° facture, reçu, virement…">
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Ex. : FAC-2026-042"
            />
          </Field>
        </div>

        <Field label="Notes">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Informations complémentaires…"
          />
        </Field>
      </form>
    </Modal>
  );
}
