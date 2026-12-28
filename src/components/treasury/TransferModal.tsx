'use client';

import { useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { errorMessage } from '@/lib/db/errors';
import {
  createCashTransfer,
  TREASURY_ACCOUNT_LIST,
  TREASURY_ACCOUNTS,
  updateCashTransfer,
  uploadTransferDocument,
} from '@/lib/db/treasury';
import { formatMoney, parseAmount } from '@/lib/money';
import { todayKey } from '@/lib/time';
import type { CashTransfer, TreasuryAccount } from '@/lib/types';

export function TransferModal({
  open,
  transfer,
  onClose,
  onSaved,
}: {
  open: boolean;
  transfer: CashTransfer | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { settings } = useApp();
  const currency = settings.currency_label;
  const [transferredOn, setTransferredOn] = useState(todayKey());
  const [fromAccount, setFromAccount] = useState<TreasuryAccount>('caisse');
  const [toAccount, setToAccount] = useState<TreasuryAccount>('banque');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [comment, setComment] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  const key = transfer?.id ?? (open ? 'new' : null);
  if (key !== openedFor) {
    setOpenedFor(key);
    if (open) {
      setTransferredOn(transfer?.transferred_on ?? todayKey());
      setFromAccount(transfer?.from_account ?? 'caisse');
      setToAccount(transfer?.to_account ?? 'banque');
      setAmount(transfer ? String(transfer.amount) : '');
      setReference(transfer?.reference ?? '');
      setComment(transfer?.comment ?? '');
      setFile(null);
      setError(null);
      setConfirmOpen(false);
      setRequestId(crypto.randomUUID());
    }
  }

  function validate() {
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Saisissez un montant positif.');
      return null;
    }
    if (fromAccount === toAccount) {
      setError('Le compte source et le compte destinataire doivent être différents.');
      return null;
    }
    if (!transferredOn || transferredOn > todayKey()) {
      setError('La date du transfert ne peut pas être dans le futur.');
      return null;
    }
    setError(null);
    return value;
  }

  async function save() {
    const value = validate();
    if (value === null) {
      setConfirmOpen(false);
      return;
    }
    setSaving(true);
    try {
      let documentPath = transfer?.document_path ?? null;
      let documentName = transfer?.document_name ?? null;
      if (file) {
        const uploaded = await uploadTransferDocument(file, transfer?.id ?? requestId);
        documentPath = uploaded.path;
        documentName = uploaded.name;
      }
      if (transfer) {
        await updateCashTransfer({
          id: transfer.id,
          transferredOn,
          fromAccount,
          toAccount,
          amount: value,
          reference,
          comment,
          documentPath,
          documentName,
        });
      } else {
        await createCashTransfer({
          transferredOn,
          fromAccount,
          toAccount,
          amount: value,
          reference,
          comment,
          documentPath,
          documentName,
          requestId,
        });
      }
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
        size="md"
        title={transfer ? 'Modifier le transfert' : 'Nouveau transfert'}
        description="Le transfert déplace un montant d’un compte vers un autre. Il ne crée ni recette ni charge."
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" required>
              <Input type="date" max={todayKey()} value={transferredOn} onChange={(e) => setTransferredOn(e.target.value)} />
            </Field>
            <Field label={`Montant (${currency})`} required>
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="tabular" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Compte source" required>
              <Select value={fromAccount} onChange={(e) => setFromAccount(e.target.value as TreasuryAccount)}>
                {TREASURY_ACCOUNT_LIST.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Compte destinataire" required>
              <Select value={toAccount} onChange={(e) => setToAccount(e.target.value as TreasuryAccount)}>
                {TREASURY_ACCOUNT_LIST.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Référence">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="N° de bordereau…" />
          </Field>
          <Field label="Commentaire">
            <Textarea value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <Field
            label="Pièce justificative"
            hint={
              transfer?.document_name
                ? `Fichier actuel : ${transfer.document_name}. Laissez vide pour le conserver.`
                : 'Facultatif : bordereau de versement, PDF ou image.'
            }
          >
            <Input type="file" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmOpen}
        title={transfer ? 'Confirmer la modification du transfert ?' : 'Confirmer le transfert ?'}
        message={`${formatMoney(parseAmount(amount) || 0, currency)} · ${TREASURY_ACCOUNTS[fromAccount]} → ${TREASURY_ACCOUNTS[toAccount]}. Les soldes de comptes seront mis à jour. Le chiffre d’affaires, les charges et le résultat net restent inchangés.`}
        confirmLabel="Confirmer"
        tone="warning"
        loading={saving}
        onConfirm={() => void save()}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
