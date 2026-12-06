'use client';

import { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { listClients } from '@/lib/db/clients';
import { errorMessage } from '@/lib/db/errors';
import { availableSessions, transferPackSessions } from '@/lib/db/packs';
import { formatCalendarDate, todayKey } from '@/lib/time';
import type { Client, ClientPack } from '@/lib/types';

export function TransferSessionsModal({
  pack,
  holder,
  onClose,
  onSaved,
}: {
  pack: ClientPack | null;
  holder: Pick<Client, 'id' | 'first_name' | 'last_name' | 'code'>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { settings } = useApp();
  const toast = useToast();
  const [clients, setClients] = useState<Client[]>([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [query, setQuery] = useState('');
  const [toClientId, setToClientId] = useState('');
  const [count, setCount] = useState('1');
  const [transferredOn, setTransferredOn] = useState(todayKey());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  if ((pack?.id ?? null) !== openedFor) {
    setOpenedFor(pack?.id ?? null);
    if (pack) {
      setQuery('');
      setToClientId('');
      setCount('1');
      setTransferredOn(todayKey());
      setNote('');
      setError(null);
      setClients([]);
      setLoadingClients(true);
    }
  }

  useEffect(() => {
    if (!pack) return;
    let cancelled = false;
    listClients()
      .then((rows) => {
        if (!cancelled) setClients(rows.filter((c) => c.id !== holder.id));
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingClients(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pack, holder.id]);

  const available = pack ? availableSessions(pack) : 0;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => {
      const hay = `${c.code} ${c.first_name} ${c.last_name} ${c.phone}`.toLowerCase();
      return hay.includes(q);
    });
  }, [clients, query]);

  async function submit() {
    if (!pack) return;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1) return setError('Indiquez un nombre entier de séances (≥ 1).');
    if (n > available) {
      return setError(`Impossible : seulement ${available} séance${available > 1 ? 's' : ''} disponible${available > 1 ? 's' : ''}.`);
    }
    if (!toClientId) return setError('Choisissez le bénéficiaire.');
    if (!transferredOn || transferredOn > todayKey()) {
      return setError('La date de transfert ne peut pas être dans le futur.');
    }

    setSaving(true);
    setError(null);
    try {
      await transferPackSessions({
        fromClientPackId: pack.id,
        toClientId,
        sessionCount: n,
        transferredOn,
        note,
      });
      const beneficiary = clients.find((c) => c.id === toClientId);
      toast.success(
        `${n} séance${n > 1 ? 's' : ''} transférée${n > 1 ? 's' : ''}${
          beneficiary ? ` à ${beneficiary.first_name} ${beneficiary.last_name}` : ''
        }.`
      );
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
      open={Boolean(pack)}
      onClose={onClose}
      size="sm"
      title="Transférer des séances"
      description={
        pack
          ? `${pack.pack_name} · ${holder.first_name} ${holder.last_name} · ${available} disponible${available > 1 ? 's' : ''}`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button onClick={submit} loading={saving} disabled={available < 1 || loadingClients}>
            Transférer
          </Button>
        </>
      }
    >
      {pack && (
        <div className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Alert tone="info">
            Le paiement reste chez {holder.first_name} {holder.last_name}. Les séances transférées
            apparaîtront sur la fiche du bénéficiaire (nouvelle numérotation de ses séances).
          </Alert>
          <p className="text-[13px] text-ink-muted">
            Pack du {formatCalendarDate(pack.sold_on)} · {settings.currency_label} : les règlements ne
            sont pas déplacés. Après transfert : titulaire{' '}
            <strong className="text-ink">{Math.max(available - (Number(count) || 0), 0)}</strong> dispo,
            bénéficiaire <strong className="text-ink">{Number.isInteger(Number(count)) ? Number(count) || 0 : 0}</strong>.
          </p>
          <Field label="Rechercher un bénéficiaire">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nom, code, téléphone…"
              disabled={loadingClients}
            />
          </Field>
          <Field label="Bénéficiaire" required>
            <Select
              value={toClientId}
              onChange={(e) => setToClientId(e.target.value)}
              disabled={loadingClients}
            >
              <option value="">{loadingClients ? 'Chargement…' : 'Sélectionner un client'}</option>
              {filtered.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.last_name} {c.first_name} · {c.code}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre de séances" required hint={`Max. ${available}`}>
              <Input
                type="number"
                min={1}
                max={available}
                step={1}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="Date du transfert" required>
              <Input
                type="date"
                value={transferredOn}
                max={todayKey()}
                onChange={(e) => setTransferredOn(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Note (optionnel)">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </Field>
        </div>
      )}
    </Modal>
  );
}
