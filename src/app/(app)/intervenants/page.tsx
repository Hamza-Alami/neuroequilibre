'use client';

import { Plus, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader } from '@/components/ui/Card';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/db/errors';
import { createPractitioner, listPractitioners } from '@/lib/db/practitioners';
import { useAsync } from '@/lib/hooks';

export default function PractitionersPage() {
  const { isAdmin } = useApp();
  const toast = useToast();
  const data = useAsync(() => listPractitioners({ includeInactive: true }), []);
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [gender, setGender] = useState('');
  const [saving, setSaving] = useState(false);

  async function create() {
    if (!first.trim() || !last.trim()) return;
    setSaving(true);
    try {
      const id = await createPractitioner({
        first_name: first.trim(),
        last_name: last.trim(),
        gender: gender === 'male' || gender === 'female' ? gender : null,
        is_active: true,
      });
      toast.success('Intervenant ajouté.');
      setOpen(false);
      window.location.href = `/intervenants/${id}`;
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Équipe"
        title="Intervenants"
        description="Professionnels du centre. L’affectation à un rendez-vous reste facultative."
        actions={
          isAdmin ? (
            <Button icon={Plus} onClick={() => setOpen(true)}>
              Ajouter
            </Button>
          ) : undefined
        }
      />
      {data.loading && !data.data ? (
        <PageLoader />
      ) : data.error ? (
        <Alert tone="error">{errorMessage(data.error)}</Alert>
      ) : !data.data?.length ? (
        <Card>
          <EmptyState icon={UserRound} title="Aucun intervenant" description="Ajoutez le premier professionnel du centre." />
        </Card>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <ul className="divide-y divide-line">
            {data.data.map((p) => (
              <li key={p.id}>
                <a href={`/intervenants/${p.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-surface-muted">
                  <span>
                    <span className="block text-[14px] font-medium text-ink">
                      {p.first_name} {p.last_name}
                    </span>
                    <span className="text-[12px] text-ink-muted">{p.profession || 'Profession non renseignée'}</span>
                  </span>
                  <Badge tone={p.is_active ? 'success' : 'neutral'}>{p.is_active ? 'Actif' : 'Inactif'}</Badge>
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nouvel intervenant">
        <div className="space-y-3">
          <Field label="Genre">
            <Select value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="">Non renseigné</option>
              <option value="female">Femme</option>
              <option value="male">Homme</option>
            </Select>
          </Field>
          <Field label="Prénom">
            <Input value={first} onChange={(e) => setFirst(e.target.value)} />
          </Field>
          <Field label="Nom">
            <Input value={last} onChange={(e) => setLast(e.target.value)} />
          </Field>
          <Button fullWidth loading={saving} onClick={create}>
            Enregistrer
          </Button>
        </div>
      </Modal>
    </>
  );
}
