'use client';

import {
  ArrowRightLeft,
  Ban,
  CalendarClock,
  CheckCircle2,
  ClipboardEdit,
  MessageCircle,
  Pencil,
  RotateCcw,
  Trash2,
  UserCheck,
  UserRound,
  UserX,
} from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@/components/app/AppProvider';
import { SessionMessageModal } from '@/components/messages/SessionMessageModal';
import { Badge, BoxTag, ConsultationBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Alert } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { toAppError } from '@/lib/db/errors';
import {
  convertConsultationToSession,
  deleteSession,
  setConsultationStatus,
  setSessionStatus,
} from '@/lib/db/sessions';
import {
  CONSULTATION_STATUS_LABELS,
  displayStatus,
  isConsultation,
} from '@/lib/status';
import { dateKey, fmt, formatCalendarDate, formatTime, sessionEnd } from '@/lib/time';
import type { SessionWithRelations } from '@/lib/types';
import { fullName } from '@/lib/utils';
import { AppointmentExtras } from './AppointmentExtras';
import { SessionForm } from './SessionForm';

type Pending =
  | 'cancel_session'
  | 'delete_session'
  | 'cancel_consultation'
  | 'no_show_consultation'
  | 'convert_consultation'
  | null;

export function SessionDetailModal({
  session,
  onClose,
  onChanged,
}: {
  session: SessionWithRelations | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { isAdmin, boxById } = useApp();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messaging, setMessaging] = useState(false);

  const close = () => {
    setEditing(false);
    setMessaging(false);
    setPending(null);
    setError(null);
    onClose();
  };

  if (!session) return <Modal open={false} onClose={close}>{null}</Modal>;

  const consult = isConsultation(session);
  const cStatus = session.consultation_status ?? 'scheduled';
  const status = displayStatus(session);
  const box = session.box ?? boxById.get(session.box_id) ?? null;
  const end = sessionEnd(session.starts_at, session.duration_minutes);
  const canConvert =
    consult &&
    session.activity?.kind !== 'accompagnement' &&
    session.activity?.kind !== 'other' &&
    (cStatus === 'scheduled' || cStatus === 'completed_not_converted');
  const consultActive = consult && cStatus !== 'cancelled' && cStatus !== 'no_show';

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      toast.success(success);
      setPending(null);
      onChanged();
      close();
    } catch (e) {
      setPending(null);
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  }

  const modalTitle = editing
    ? consult
      ? 'Modifier la consultation'
      : 'Modifier la séance'
    : fullName(session.client);

  const modalDescription = editing
    ? `${fullName(session.client)} · ${formatCalendarDate(dateKey(session.starts_at), 'd MMMM yyyy')}`
    : consult
      ? `Consultation · ${CONSULTATION_STATUS_LABELS[cStatus]}`
      : session.session_number
        ? `Séance n°${session.session_number}`
        : 'Séance annulée';

  return (
    <>
      <Modal open onClose={close} size={editing ? 'lg' : 'md'} title={modalTitle} description={modalDescription}>
        {editing ? (
          <SessionForm
            mode="edit"
            variant="modal"
            session={session}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              toast.success(consult ? 'Consultation mise à jour.' : 'Séance mise à jour.');
              onChanged();
              close();
            }}
          />
        ) : (
          <div className="space-y-5">
            {error && <Alert tone="error">{error}</Alert>}

            <div className="grid grid-cols-2 gap-4 rounded-xl bg-surface-muted p-4">
              <div>
                <p className="text-[12px] text-ink-muted">Date</p>
                <p className="mt-0.5 text-[14px] font-medium capitalize text-ink">
                  {formatCalendarDate(dateKey(session.starts_at), 'EEEE d MMMM yyyy')}
                </p>
              </div>
              <div>
                <p className="text-[12px] text-ink-muted">Horaire</p>
                <p className="tabular mt-0.5 text-[14px] font-medium text-ink">
                  {formatTime(session.starts_at)} – {formatTime(end)}{' '}
                  <span className="font-normal text-ink-muted">({session.duration_minutes} min)</span>
                </p>
              </div>
              <div>
                <p className="text-[12px] text-ink-muted">Box</p>
                <div className="mt-0.5">{box ? <BoxTag name={box.name} color={box.color} /> : '—'}</div>
              </div>
              <div>
                <p className="text-[12px] text-ink-muted">Statut</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {consult ? <ConsultationBadge status={cStatus} /> : <StatusBadge status={status} />}
                </div>
              </div>
            </div>

            {!consult && session.consultation_status === 'converted' && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-success/25 bg-success-50 px-3.5 py-2.5 text-[13px] text-success">
                <Badge tone="success" dot>
                  Convertie depuis la consultation initiale
                </Badge>
                {session.converted_at && (
                  <span className="text-[12px] text-ink-soft">
                    Convertie le {fmt(session.converted_at, "d MMM yyyy 'à' HH:mm")}
                  </span>
                )}
              </div>
            )}

            {session.gap_override && (
              <p className="flex items-center gap-2 text-[12px] text-warning">
                <CalendarClock className="h-3.5 w-3.5" />
                Réservée malgré l’alerte d’écart entre rendez-vous.
              </p>
            )}

            <AppointmentExtras session={session} onChanged={onChanged} />

            {session.notes && (
              <div>
                <p className="mb-1 text-[12px] font-medium text-ink-muted">Notes</p>
                <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-soft">{session.notes}</p>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon={UserRound} href={`/clients/${session.client_id}`}>
                Fiche client
              </Button>
              {!consult && session.status !== 'cancelled' && session.activity?.kind !== 'accompagnement' && session.activity?.kind !== 'other' && (
                <Button
                  variant="subtle"
                  size="sm"
                  icon={ClipboardEdit}
                  href={`/clients/${session.client_id}/evaluation/${session.id}`}
                >
                  {session.has_assessment ? 'Voir l’évaluation' : 'Remplir l’évaluation'}
                </Button>
              )}
              {((consult && cStatus === 'scheduled' && status === 'upcoming') || (!consult && status === 'upcoming')) && (
                <Button variant="secondary" size="sm" icon={MessageCircle} onClick={() => setMessaging(true)}>
                  Confirmation / rappel
                </Button>
              )}
            </div>

            {consult ? (
              <div className="space-y-3 border-t border-line pt-5">
                {canConvert && (
                  <Button
                    fullWidth
                    icon={ArrowRightLeft}
                    loading={busy && pending === null}
                    onClick={() => setPending('convert_consultation')}
                  >
                    Convertir en séance
                  </Button>
                )}
                <div className="flex flex-wrap gap-2">
                  {consultActive && (
                    <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEditing(true)}>
                      Modifier
                    </Button>
                  )}
                  {cStatus === 'scheduled' && (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={UserCheck}
                        loading={busy && pending === null}
                        onClick={() =>
                          run(
                            () => setConsultationStatus(session.id, 'completed_not_converted'),
                            'Consultation marquée « Réalisée non convertie ».'
                          )
                        }
                      >
                        Réalisée non convertie
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={UserX}
                        onClick={() => setPending('no_show_consultation')}
                        className="text-warning hover:bg-warning-50"
                      >
                        Non honorée
                      </Button>
                    </>
                  )}
                  {cStatus === 'completed_not_converted' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={RotateCcw}
                      onClick={() =>
                        run(() => setConsultationStatus(session.id, 'scheduled'), 'Consultation remise à « Planifiée ».')
                      }
                    >
                      Remettre à planifiée
                    </Button>
                  )}
                  {consultActive ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Ban}
                      onClick={() => setPending('cancel_consultation')}
                      className="text-danger hover:bg-danger-50 hover:text-danger"
                    >
                      Annuler
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={RotateCcw}
                      onClick={() =>
                        run(() => setConsultationStatus(session.id, 'scheduled'), 'Consultation rétablie à « Planifiée ».')
                      }
                    >
                      Rétablir
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 border-t border-line pt-5">
                {session.status !== 'cancelled' && (
                  <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEditing(true)}>
                    Modifier
                  </Button>
                )}
                {session.status === 'scheduled' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={CheckCircle2}
                    loading={busy && pending === null}
                    onClick={() => run(() => setSessionStatus(session.id, 'completed'), 'Séance marquée comme réalisée.')}
                  >
                    Marquer réalisée
                  </Button>
                )}
                {session.status === 'completed' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={RotateCcw}
                    onClick={() => run(() => setSessionStatus(session.id, 'scheduled'), 'Statut remis à « planifiée ».')}
                  >
                    Remettre à planifiée
                  </Button>
                )}
                {session.status !== 'cancelled' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Ban}
                    onClick={() => setPending('cancel_session')}
                    className="text-danger hover:bg-danger-50 hover:text-danger"
                  >
                    Annuler la séance
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={RotateCcw}
                    onClick={() => run(() => setSessionStatus(session.id, 'scheduled'), 'Séance rétablie.')}
                  >
                    Rétablir
                  </Button>
                )}
                {isAdmin && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Trash2}
                    onClick={() => setPending('delete_session')}
                    className="ml-auto text-danger hover:bg-danger-50 hover:text-danger"
                  >
                    Supprimer
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={pending === 'convert_consultation'}
        tone="warning"
        title="Convertir en première séance de neurofeedback ?"
        message="La consultation passera à « Convertie en séance », la première séance (n°1) sera enregistrée sur ce créneau, le compteur de séances du client sera mis à jour et la couleur passera du bleu au vert dans le planning. L’historique initial est conservé sans double comptabilisation."
        confirmLabel="Convertir en séance"
        cancelLabel="Retour"
        loading={busy}
        onConfirm={() => run(() => convertConsultationToSession(session.id), 'Consultation convertie en séance n°1.')}
        onCancel={() => setPending(null)}
      />

      <ConfirmDialog
        open={pending === 'no_show_consultation'}
        tone="warning"
        title="Marquer cette consultation « Non honorée » ?"
        message="Le créneau sera libéré. La consultation restera conservée dans le planning (en orange), l’historique client et les statistiques sans impacter le compteur de séances."
        confirmLabel="Marquer non honorée"
        cancelLabel="Retour"
        loading={busy}
        onConfirm={() => run(() => setConsultationStatus(session.id, 'no_show'), 'Consultation marquée « Non honorée ».')}
        onCancel={() => setPending(null)}
      />

      <ConfirmDialog
        open={pending === 'cancel_consultation'}
        title="Annuler cette consultation ?"
        message="Le créneau sera libéré. La consultation restera visible dans le planning (en orange), l’historique et les statistiques sans impacter le compteur de séances."
        confirmLabel="Annuler la consultation"
        cancelLabel="Retour"
        loading={busy}
        onConfirm={() => run(() => setConsultationStatus(session.id, 'cancelled'), 'Consultation annulée.')}
        onCancel={() => setPending(null)}
      />

      <ConfirmDialog
        open={pending === 'cancel_session'}
        title="Annuler cette séance ?"
        message="Le créneau sera libéré. La séance restera visible dans l’historique avec le statut « Annulée »."
        confirmLabel="Annuler la séance"
        cancelLabel="Retour"
        loading={busy}
        onConfirm={() => run(() => setSessionStatus(session.id, 'cancelled'), 'Séance annulée.')}
        onCancel={() => setPending(null)}
      />

      <ConfirmDialog
        open={pending === 'delete_session'}
        title="Supprimer définitivement ?"
        message="La séance et son évaluation seront supprimées. Cette action est irréversible. Préférez « Annuler » pour garder une trace."
        confirmLabel="Supprimer"
        loading={busy}
        onConfirm={() => run(() => deleteSession(session.id), 'Séance supprimée.')}
        onCancel={() => setPending(null)}
      />

      <SessionMessageModal session={session} open={messaging} onClose={() => setMessaging(false)} />
    </>
  );
}
