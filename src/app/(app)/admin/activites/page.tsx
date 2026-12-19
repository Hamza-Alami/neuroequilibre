'use client';

import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, PageHeader } from '@/components/ui/Card';
import { Alert, EmptyState, PageLoader } from '@/components/ui/Feedback';
import { Field, Input, Switch } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import {
  createActivity,
  createSubtype,
  deleteActivity,
  deleteSubtype,
  listActivities,
  listSubtypes,
  updateActivity,
  updateSubtype,
} from '@/lib/db/activities';
import { errorMessage } from '@/lib/db/errors';
import { useAsync } from '@/lib/hooks';
import { parseAmount } from '@/lib/money';
import type { Activity } from '@/lib/types';

export default function ActivitiesAdminPage() {
  const toast = useToast();
  const data = useAsync(async () => {
    const activities = await listActivities({ includeInactive: true });
    const subtypes = await listSubtypes(undefined, { includeInactive: true });
    return { activities, subtypes };
  }, []);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function guarded(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await data.reload({ silent: true });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await guarded(() => createActivity({ name: name.trim(), kind: 'other' }, (data.data?.activities.length ?? 0) + 1), 'Activité ajoutée.');
    setName('');
  }

  if (data.loading && !data.data) return <PageLoader />;
  if (data.error) return <Alert tone="error">{errorMessage(data.error)}</Alert>;

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Activités"
        description="Référentiel des activités et sous-activités. Une activité déjà utilisée est désactivée plutôt que supprimée."
      />
      <div className="space-y-5">
        {(data.data?.activities ?? []).map((activity) => (
          <ActivityCard
            key={activity.id}
            activity={activity}
            subtypes={(data.data?.subtypes ?? []).filter((s) => s.activity_id === activity.id)}
            busy={busy}
            onSave={(patch) => guarded(() => updateActivity(activity.id, patch), 'Activité mise à jour.')}
            onDelete={() => guarded(() => deleteActivity(activity.id), 'Activité retirée ou désactivée.')}
            onAddSubtype={(label) =>
              guarded(
                () => createSubtype(activity.id, label, (data.data?.subtypes.filter((s) => s.activity_id === activity.id).length ?? 0) + 1),
                'Sous-activité ajoutée.'
              )
            }
            onToggleSubtype={(id, active) => guarded(() => updateSubtype(id, { is_active: active }), 'Sous-activité mise à jour.')}
            onRenameSubtype={(id, label) => guarded(() => updateSubtype(id, { name: label }), 'Sous-activité renommée.')}
            onDeleteSubtype={(id) => guarded(() => deleteSubtype(id), 'Sous-activité retirée ou désactivée.')}
          />
        ))}
        <Card>
          <CardHeader title="Nouvelle activité" />
          <form onSubmit={add} className="flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom de l’activité" />
            <Button type="submit" icon={Plus} loading={busy}>
              Ajouter
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}

function ActivityCard({
  activity,
  subtypes,
  busy,
  onSave,
  onDelete,
  onAddSubtype,
  onToggleSubtype,
  onRenameSubtype,
  onDeleteSubtype,
}: {
  activity: Activity;
  subtypes: { id: string; name: string; is_active: boolean }[];
  busy: boolean;
  onSave: (patch: Partial<Activity>) => void;
  onDelete: () => void;
  onAddSubtype: (name: string) => void;
  onToggleSubtype: (id: string, active: boolean) => void;
  onRenameSubtype: (id: string, name: string) => void;
  onDeleteSubtype: (id: string) => void;
}) {
  const [draft, setDraft] = useState(activity);
  const [subName, setSubName] = useState('');

  return (
    <Card>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-ink">{activity.name}</h2>
          <p className="text-[12px] text-ink-muted">{activity.is_active ? 'Active' : 'Désactivée'}</p>
        </div>
        <Switch checked={draft.is_active} onChange={(v) => setDraft({ ...draft, is_active: v })} label="Active" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom">
          <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label="Tarif consultation par défaut">
          <Input
            value={String(draft.default_consultation_price)}
            onChange={(e) => setDraft({ ...draft, default_consultation_price: parseAmount(e.target.value) || 0 })}
          />
        </Field>
        <Field label="Durée consultation (min)">
          <Input
            type="number"
            value={draft.default_consultation_minutes}
            onChange={(e) => setDraft({ ...draft, default_consultation_minutes: Number(e.target.value) })}
          />
        </Field>
        <Field label="Durée séance (min)">
          <Input
            type="number"
            value={draft.default_session_minutes}
            onChange={(e) => setDraft({ ...draft, default_session_minutes: Number(e.target.value) })}
          />
        </Field>
        <Field label="Tarif séance individuelle par défaut" hint="Utilisé hors pack. Vide = à saisir sur le rendez-vous.">
          <Input
            value={draft.default_session_price == null ? '' : String(draft.default_session_price)}
            onChange={(e) =>
              setDraft({
                ...draft,
                default_session_price: e.target.value.trim() === '' ? null : parseAmount(e.target.value) || 0,
              })
            }
          />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          loading={busy}
          onClick={() =>
            onSave({
              name: draft.name,
              is_active: draft.is_active,
              default_consultation_price: draft.default_consultation_price,
              default_consultation_minutes: draft.default_consultation_minutes,
              default_session_minutes: draft.default_session_minutes,
              default_session_price: draft.default_session_price,
              consultation_billable: draft.default_consultation_price > 0 || activity.kind !== 'neurofeedback',
            })
          }
        >
          Enregistrer
        </Button>
        {activity.kind !== 'neurofeedback' && (
          <Button variant="secondary" onClick={onDelete}>
            Supprimer ou désactiver
          </Button>
        )}
      </div>
      {activity.requires_subtype && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-[13px] font-medium text-ink">Sous-activités</p>
          {subtypes.length === 0 ? (
            <EmptyState title="Aucune sous-activité" />
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {subtypes.map((s) => (
                <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                  <Input
                    defaultValue={s.name}
                    onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && onRenameSubtype(s.id, e.target.value.trim())}
                  />
                  <Switch checked={s.is_active} onChange={(v) => onToggleSubtype(s.id, v)} />
                  <Button variant="ghost" size="sm" onClick={() => onDeleteSubtype(s.id)}>
                    Retirer
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!subName.trim()) return;
              onAddSubtype(subName.trim());
              setSubName('');
            }}
          >
            <Input value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Nouvelle sous-activité" />
            <Button type="submit" variant="secondary">
              Ajouter
            </Button>
          </form>
        </div>
      )}
    </Card>
  );
}
