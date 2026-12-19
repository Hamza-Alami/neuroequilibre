'use client';

import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, StatCard } from '@/components/ui/Card';
import { Alert, PageLoader } from '@/components/ui/Feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Tabs } from '@/components/ui/Segmented';
import { useToast } from '@/components/ui/Toast';
import { listActivities, listSubtypes } from '@/lib/db/activities';
import { listClients } from '@/lib/db/clients';
import { errorMessage } from '@/lib/db/errors';
import {
  downloadDocument,
  getBank,
  getPractitioner,
  listCompensation,
  listDocuments,
  listPractitionerSessions,
  listRates,
  listScopes,
  listSettlements,
  replaceScopes,
  saveBank,
  settlePractitioner,
  updatePractitioner,
  uploadDocument,
  upsertRate,
} from '@/lib/db/practitioners';
import { useAsync } from '@/lib/hooks';
import { formatMoney, parseAmount } from '@/lib/money';
import { formatDate, todayKey } from '@/lib/time';
import type {
  Activity,
  ActivitySubtype,
  CompensationMode,
  DocumentKind,
  PayStatus,
  Practitioner,
  PractitionerScope,
  PrestationKind,
  SettlementMethod,
} from '@/lib/types';

const PAY: Record<PayStatus, string> = {
  unassigned: 'En attente d’affectation',
  not_done: 'Non réalisée',
  awaiting_client: 'En attente de paiement client',
  payable: 'À régler',
  settled: 'Réglée',
};

const KINDS: { key: PrestationKind; label: string }[] = [
  { key: 'consultation', label: 'Consultation' },
  { key: 'session_individual', label: 'Séance individuelle' },
  { key: 'session_pack', label: 'Séance dans un pack' },
];

export default function PractitionerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAdmin, settings } = useApp();
  const toast = useToast();
  const money = (n: number) => formatMoney(n, settings.currency_label);
  const [tab, setTab] = useState<'fiche' | 'finance' | 'docs'>('fiche');

  const data = useAsync(async () => {
    const practitioner = await getPractitioner(id, { withAdminNotes: isAdmin });
    const [scopes, activities, subtypes, history] = await Promise.all([
      listScopes(id),
      listActivities({ includeInactive: true }),
      listSubtypes(undefined, { includeInactive: true }),
      listPractitionerSessions(id),
    ]);
    if (!isAdmin) {
      return { practitioner, scopes, activities, subtypes, history, rates: [], bank: null, docs: [], rows: [], settlements: [], clients: [] };
    }
    const [rates, bank, docs, rows, settlements, clients] = await Promise.all([
      listRates(id),
      getBank(id),
      listDocuments(id),
      listCompensation(id),
      listSettlements(id),
      listClients(),
    ]);
    return { practitioner, scopes, activities, subtypes, history, rates, bank, docs, rows, settlements, clients };
  }, [id, isAdmin]);

  const rows = useMemo(() => data.data?.rows ?? [], [data.data]);
  const stats = useMemo(() => {
    const done = rows.filter((r) => r.pay_status !== 'not_done' && r.pay_status !== 'unassigned');
    const sum = (pred: (s: PayStatus) => boolean) =>
      rows.filter((r) => pred(r.pay_status)).reduce((a, r) => a + (r.compensation_amount ?? 0), 0);
    const ca = done.reduce((a, r) => a + (r.client_amount ?? 0), 0);
    const paid = sum((s) => s === 'settled');
    const payable = sum((s) => s === 'payable');
    return {
      consultations: done.filter((r) => r.appointment_type === 'consultation').length,
      sessions: done.filter((r) => r.appointment_type === 'session').length,
      ca,
      calculated: rows.reduce((a, r) => a + (r.compensation_amount ?? 0), 0),
      awaiting: sum((s) => s === 'awaiting_client'),
      payable,
      paid,
      remaining: payable,
      centre: ca - rows.reduce((a, r) => a + (r.compensation_amount ?? 0), 0),
    };
  }, [rows]);

  if (data.loading && !data.data) return <PageLoader />;
  if (data.error) return <Alert tone="error">{errorMessage(data.error)}</Alert>;
  const p = data.data?.practitioner;
  if (!p) return <Alert tone="error">Intervenant introuvable.</Alert>;

  return (
    <>
      <PageHeader
        eyebrow="Intervenants"
        title={`${p.first_name} ${p.last_name}`}
        description={p.profession || 'Fiche intervenant'}
        actions={<Badge tone={p.is_active ? 'success' : 'neutral'}>{p.is_active ? 'Actif' : 'Inactif'}</Badge>}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'fiche', label: 'Fiche' },
          ...(isAdmin
            ? [
                { value: 'finance' as const, label: 'Situation financière' },
                { value: 'docs' as const, label: 'Documents' },
              ]
            : []),
        ]}
      />

      {tab === 'fiche' && (
        <div className="mt-4 space-y-4">
          <PractitionerFiche
            key={`${p.id}-${p.updated_at}-${p.is_active}`}
            practitioner={p}
            isAdmin={isAdmin}
            activities={data.data?.activities ?? []}
            subtypes={data.data?.subtypes ?? []}
            scopes={data.data?.scopes ?? []}
            bank={data.data?.bank ?? null}
            onSaved={async () => {
              toast.success('Fiche enregistrée.');
              await data.reload({ silent: true });
            }}
            onError={(e) => toast.error(e)}
          />
          <Card>
            <h2 className="mb-3 text-[15px] font-semibold">Historique des consultations et séances</h2>
            {(data.data?.history ?? []).length === 0 ? (
              <p className="text-[13px] text-ink-muted">Aucun rendez-vous affecté.</p>
            ) : (
              <ul className="divide-y divide-line text-[13px]">
                {(data.data?.history ?? []).map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {formatDate(s.starts_at)} · {s.client ? `${s.client.first_name} ${s.client.last_name}` : 'Client'}
                    </span>
                    <span className="text-ink-muted">
                      {s.appointment_type === 'consultation' ? 'Consultation' : 'Séance'}
                      {s.activity?.name ? ` · ${s.activity.name}` : ''}
                      {s.subtype?.name ? ` · ${s.subtype.name}` : ''}
                      {s.status === 'cancelled' ? ' · Annulé' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'finance' && isAdmin && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Consultations réalisées" value={String(stats.consultations)} />
            <StatCard label="Séances réalisées" value={String(stats.sessions)} />
            <StatCard label="Chiffre d’affaires" value={money(stats.ca)} />
            <StatCard label="Rémunération calculée" value={money(stats.calculated)} />
            <StatCard label="En attente client" value={money(stats.awaiting)} />
            <StatCard label="À régler" value={money(stats.payable)} />
            <StatCard label="Déjà versée" value={money(stats.paid)} />
            <StatCard label="Part centre" value={money(stats.centre)} />
          </div>

          <Card>
            <h2 className="mb-3 text-[15px] font-semibold">Conditions de rémunération</h2>
            <div className="space-y-3">
              {KINDS.map((k) => {
                const rate = data.data?.rates.find((r) => r.prestation_kind === k.key);
                return (
                  <RateEditor
                    key={k.key}
                    label={k.label}
                    mode={rate?.mode ?? 'percent'}
                    value={rate?.value ?? 50}
                    onSave={async (mode, value) => {
                      await upsertRate({ practitioner_id: id, prestation_kind: k.key, mode, value });
                      toast.success('Conditions enregistrées. Les rémunérations déjà calculées ne sont pas recalculées rétroactivement si elles sont réglées.');
                      await data.reload({ silent: true });
                    }}
                  />
                );
              })}
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 text-[15px] font-semibold">Coordonnées bancaires</h2>
            <BankEditor
              initial={data.data?.bank}
              onSave={async (bank) => {
                await saveBank(id, bank);
                toast.success('Coordonnées enregistrées.');
              }}
            />
          </Card>

          <SettlementPanel
            rows={rows}
            clients={data.data?.clients ?? []}
            money={money}
            onSettle={async (sessionIds, method, reference, comment) => {
              await settlePractitioner({
                practitionerId: id,
                sessionIds,
                paidOn: todayKey(),
                method,
                reference,
                comment,
              });
              toast.success('Règlement enregistré.');
              await data.reload({ silent: true });
            }}
          />

          <Card padded={false} className="overflow-hidden">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-surface-muted text-ink-muted">
                <tr>
                  {['Date', 'Client', 'Prestation', 'Tarif', 'Rémunération', 'Statut'].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const client = data.data?.clients.find((c) => c.id === r.client_id);
                  return (
                    <tr key={r.session_id} className="border-t border-line">
                      <td className="px-3 py-2">{formatDate(r.starts_at)}</td>
                      <td className="px-3 py-2">{client ? `${client.first_name} ${client.last_name}` : '—'}</td>
                      <td className="px-3 py-2">{r.appointment_type === 'consultation' ? 'Consultation' : 'Séance'}</td>
                      <td className="px-3 py-2">{money(r.client_amount ?? 0)}</td>
                      <td className="px-3 py-2">{money(r.compensation_amount ?? 0)}</td>
                      <td className="px-3 py-2">{PAY[r.pay_status]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <Card>
            <h2 className="mb-2 text-[15px] font-semibold">Historique des règlements</h2>
            <ul className="space-y-1 text-[13px]">
              {(data.data?.settlements ?? []).map((s) => (
                <li key={s.id}>
                  {formatDate(s.paid_on)} · {money(s.amount)} · {s.method}
                  {s.reference ? ` · ${s.reference}` : ''}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {tab === 'docs' && isAdmin && (
        <Card className="mt-4 space-y-3">
          <Field label="Déposer un document (PDF, JPG, PNG)">
            <Input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  await uploadDocument(id, 'other', file);
                  toast.success('Document déposé.');
                  await data.reload({ silent: true });
                } catch (err) {
                  toast.error(err);
                }
              }}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {(['cv', 'diploma', 'certificate', 'contract'] as DocumentKind[]).map((kind) => (
              <label key={kind} className="text-[12px] text-ink-muted">
                {DOC_LABELS[kind]}
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  className="ml-2"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    await uploadDocument(id, kind, file);
                    await data.reload({ silent: true });
                  }}
                />
              </label>
            ))}
          </div>
          <ul className="divide-y divide-line">
            {(data.data?.docs ?? []).map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2 text-[13px]">
                <span>
                  {d.file_name} · {DOC_LABELS[d.kind]}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const url = await downloadDocument(d.storage_path);
                    window.open(url, '_blank');
                  }}
                >
                  Télécharger
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

const DOC_LABELS: Record<DocumentKind, string> = {
  cv: 'CV',
  diploma: 'Diplôme',
  certificate: 'Certificat de formation',
  contract: 'Contrat de collaboration',
  other: 'Autre document',
};

function emptyToNull(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function PractitionerFiche({
  practitioner,
  isAdmin,
  activities,
  subtypes,
  scopes,
  bank,
  onSaved,
  onError,
}: {
  practitioner: Practitioner;
  isAdmin: boolean;
  activities: Activity[];
  subtypes: ActivitySubtype[];
  scopes: PractitionerScope[];
  bank: { bank_name: string | null; account_holder: string | null; rib: string | null } | null;
  onSaved: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const [gender, setGender] = useState(practitioner.gender ?? '');
  const [firstName, setFirstName] = useState(practitioner.first_name);
  const [lastName, setLastName] = useState(practitioner.last_name);
  const [phone, setPhone] = useState(practitioner.phone ?? '');
  const [email, setEmail] = useState(practitioner.email ?? '');
  const [address, setAddress] = useState(practitioner.address ?? '');
  const [profession, setProfession] = useState(practitioner.profession ?? '');
  const [specialties, setSpecialties] = useState(practitioner.specialties ?? '');
  const [qualifications, setQualifications] = useState(practitioner.qualifications ?? '');
  const [availability, setAvailability] = useState(practitioner.availability ?? '');
  const [startedOn, setStartedOn] = useState(practitioner.started_on ?? '');
  const [endedOn, setEndedOn] = useState(practitioner.ended_on ?? '');
  const [active, setActive] = useState(practitioner.is_active);
  const [adminNotes, setAdminNotes] = useState(practitioner.admin_notes ?? '');
  const [selectedScopes, setSelectedScopes] = useState(() =>
    scopes.map((s) => `${s.activity_id}:${s.subtype_id ?? ''}`)
  );
  const [bankName, setBankName] = useState(bank?.bank_name ?? '');
  const [accountHolder, setAccountHolder] = useState(bank?.account_holder ?? '');
  const [rib, setRib] = useState(bank?.rib ?? '');
  const [saving, setSaving] = useState(false);

  function toggleScope(key: string) {
    setSelectedScopes((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));
  }

  async function save() {
    if (!firstName.trim() || !lastName.trim()) {
      onError(new Error('Le nom et le prénom sont obligatoires.'));
      return;
    }
    setSaving(true);
    try {
      await updatePractitioner(practitioner.id, {
        gender: gender === 'male' || gender === 'female' ? gender : null,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: emptyToNull(phone),
        email: emptyToNull(email),
        address: emptyToNull(address),
        profession: emptyToNull(profession),
        specialties: emptyToNull(specialties),
        qualifications: emptyToNull(qualifications),
        availability: emptyToNull(availability),
        started_on: emptyToNull(startedOn),
        ended_on: emptyToNull(endedOn),
        is_active: active,
        admin_notes: emptyToNull(adminNotes),
      });
      await replaceScopes(
        practitioner.id,
        selectedScopes.map((key) => {
          const [activity_id, subtype] = key.split(':');
          return { activity_id, subtype_id: subtype || null };
        })
      );
      await saveBank(practitioner.id, { bank_name: bankName, account_holder: accountHolder, rib });
      await onSaved();
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  }

  const nfActivities = activities.filter((a) => !a.requires_subtype);

  return (
    <Card className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Genre">
          <Select value={gender} disabled={!isAdmin} onChange={(e) => setGender(e.target.value)}>
            <option value="">Non renseigné</option>
            <option value="female">Femme</option>
            <option value="male">Homme</option>
          </Select>
        </Field>
        <Field label="Statut">
          <Select value={active ? 'active' : 'inactive'} disabled={!isAdmin} onChange={(e) => setActive(e.target.value === 'active')}>
            <option value="active">Actif</option>
            <option value="inactive">Inactif</option>
          </Select>
        </Field>
        <Field label="Prénom">
          <Input value={firstName} disabled={!isAdmin} onChange={(e) => setFirstName(e.target.value)} />
        </Field>
        <Field label="Nom">
          <Input value={lastName} disabled={!isAdmin} onChange={(e) => setLastName(e.target.value)} />
        </Field>
        <Field label="Téléphone">
          <Input value={phone} disabled={!isAdmin} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Adresse e-mail">
          <Input value={email} disabled={!isAdmin} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Profession">
          <Input value={profession} disabled={!isAdmin} onChange={(e) => setProfession(e.target.value)} />
        </Field>
        <Field label="Spécialités">
          <Input value={specialties} disabled={!isAdmin} onChange={(e) => setSpecialties(e.target.value)} />
        </Field>
        <Field label="Date de début de collaboration">
          <Input type="date" value={startedOn} disabled={!isAdmin} onChange={(e) => setStartedOn(e.target.value)} />
        </Field>
        <Field label="Date de fin de collaboration">
          <Input type="date" value={endedOn} disabled={!isAdmin} onChange={(e) => setEndedOn(e.target.value)} />
        </Field>
      </div>
      <Field label="Adresse">
        <Input value={address} disabled={!isAdmin} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label="Diplômes et qualifications">
        <Textarea value={qualifications} disabled={!isAdmin} onChange={(e) => setQualifications(e.target.value)} />
      </Field>
      <Field label="Disponibilités">
        <Textarea value={availability} disabled={!isAdmin} onChange={(e) => setAvailability(e.target.value)} />
      </Field>
      {isAdmin && (
        <Field label="Observations administratives">
          <Textarea value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} />
        </Field>
      )}
      <p className="text-[13px] font-medium text-ink">Activités et sous-activités exercées</p>
      <div className="flex flex-wrap gap-2">
        {nfActivities.map((a) => {
          const key = `${a.id}:`;
          return (
            <label key={key} className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" disabled={!isAdmin} checked={selectedScopes.includes(key)} onChange={() => toggleScope(key)} />
              {a.name}
            </label>
          );
        })}
        {subtypes.map((s) => {
          const key = `${s.activity_id}:${s.id}`;
          return (
            <label key={s.id} className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" disabled={!isAdmin} checked={selectedScopes.includes(key)} onChange={() => toggleScope(key)} />
              {s.name}
            </label>
          );
        })}
      </div>
      {isAdmin && (
        <>
          <p className="text-[13px] font-medium text-ink">Coordonnées bancaires (facultatif)</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input placeholder="Banque" value={bankName} onChange={(e) => setBankName(e.target.value)} />
            <Input placeholder="Titulaire" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} />
            <Input placeholder="RIB" value={rib} onChange={(e) => setRib(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button loading={saving} onClick={save}>
              Enregistrer
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await updatePractitioner(practitioner.id, { is_active: !practitioner.is_active });
                  await onSaved();
                } catch (e) {
                  onError(e);
                }
              }}
            >
              {practitioner.is_active ? 'Désactiver' : 'Réactiver'}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

function RateEditor({
  label,
  mode,
  value,
  onSave,
}: {
  label: string;
  mode: CompensationMode;
  value: number;
  onSave: (mode: CompensationMode, value: number) => Promise<void>;
}) {
  const [m, setM] = useState<CompensationMode>(mode);
  const [v, setV] = useState(String(value));
  return (
    <div className="grid items-end gap-2 sm:grid-cols-[1fr_140px_120px_auto]">
      <p className="text-[13px] text-ink">{label}</p>
      <Select value={m} onChange={(e) => setM(e.target.value as CompensationMode)}>
        <option value="percent">Pourcentage</option>
        <option value="fixed">Forfait</option>
      </Select>
      <Input value={v} onChange={(e) => setV(e.target.value)} />
      <Button size="sm" variant="secondary" onClick={() => onSave(m, parseAmount(v) || 0)}>
        OK
      </Button>
    </div>
  );
}

function BankEditor({
  initial,
  onSave,
}: {
  initial: { bank_name: string | null; account_holder: string | null; rib: string | null } | null | undefined;
  onSave: (bank: { bank_name: string; account_holder: string; rib: string }) => Promise<void>;
}) {
  const [bank, setBank] = useState({
    bank_name: initial?.bank_name ?? '',
    account_holder: initial?.account_holder ?? '',
    rib: initial?.rib ?? '',
  });
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <Input placeholder="Banque" value={bank.bank_name} onChange={(e) => setBank({ ...bank, bank_name: e.target.value })} />
      <Input placeholder="Titulaire" value={bank.account_holder} onChange={(e) => setBank({ ...bank, account_holder: e.target.value })} />
      <Input placeholder="RIB" value={bank.rib} onChange={(e) => setBank({ ...bank, rib: e.target.value })} />
      <Button size="sm" variant="secondary" onClick={() => onSave(bank)}>
        Enregistrer
      </Button>
    </div>
  );
}

function SettlementPanel({
  rows,
  clients,
  money,
  onSettle,
}: {
  rows: { session_id: string; client_id: string; pay_status: PayStatus; compensation_amount: number | null }[];
  clients: { id: string; first_name: string; last_name: string }[];
  money: (n: number) => string;
  onSettle: (ids: string[], method: SettlementMethod, reference: string, comment: string) => Promise<void>;
}) {
  const payable = rows.filter((r) => r.pay_status === 'payable');
  const [selected, setSelected] = useState<string[]>([]);
  const [method, setMethod] = useState<SettlementMethod>('especes');
  const [reference, setReference] = useState('');
  const [comment, setComment] = useState('');
  const total = payable.filter((r) => selected.includes(r.session_id)).reduce((a, r) => a + (r.compensation_amount ?? 0), 0);

  return (
    <Card>
      <h2 className="mb-3 text-[15px] font-semibold">Régler l’intervenant</h2>
      {payable.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Aucune prestation à régler.</p>
      ) : (
        <ul className="mb-3 space-y-1">
          {payable.map((r) => {
            const client = clients.find((c) => c.id === r.client_id);
            return (
              <li key={r.session_id}>
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={selected.includes(r.session_id)}
                    onChange={(e) =>
                      setSelected((cur) => (e.target.checked ? [...cur, r.session_id] : cur.filter((id) => id !== r.session_id)))
                    }
                  />
                  {client ? `${client.first_name} ${client.last_name}` : 'Client'} · {money(r.compensation_amount ?? 0)}
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <Select value={method} onChange={(e) => setMethod(e.target.value as SettlementMethod)}>
          <option value="especes">Espèces</option>
          <option value="cheque">Chèque</option>
          <option value="virement">Virement bancaire</option>
        </Select>
        <Input placeholder="Référence chèque / virement" value={reference} onChange={(e) => setReference(e.target.value)} />
        <Input placeholder="Commentaire" value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
      <Button className="mt-3" disabled={!selected.length} onClick={() => onSettle(selected, method, reference, comment)}>
        Régler {money(total)}
      </Button>
    </Card>
  );
}
