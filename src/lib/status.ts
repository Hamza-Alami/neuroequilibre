import type { ConsultationStatus, DisplayStatus, Session } from '@/lib/types';

export function isConsultation(session: Pick<Session, 'appointment_type'>) {
  return session.appointment_type === 'consultation';
}

export function isNeuroSession(session: Pick<Session, 'appointment_type'>) {
  return session.appointment_type !== 'consultation';
}

export function isActiveNeuroSession(session: Pick<Session, 'appointment_type' | 'status'>) {
  return isNeuroSession(session) && session.status !== 'cancelled';
}

export function displayStatus(session: Pick<Session, 'status' | 'starts_at'>, now = Date.now()): DisplayStatus {
  if (session.status === 'cancelled') return 'cancelled';
  if (session.status === 'completed') return 'completed';
  return new Date(session.starts_at).getTime() >= now ? 'upcoming' : 'past';
}

export const STATUS_LABELS: Record<DisplayStatus, string> = {
  upcoming: 'À venir',
  past: 'Passée',
  completed: 'Réalisée',
  cancelled: 'Annulée',
};

export const CONSULTATION_STATUS_LABELS: Record<ConsultationStatus, string> = {
  scheduled: 'Planifiée',
  cancelled: 'Annulée',
  no_show: 'Non honorée',
  completed_not_converted: 'Réalisée non convertie',
  converted: 'Convertie en séance',
};

export type PlanningVisualKind =
  | 'consultation'
  | 'consultation_inactive'
  | 'session'
  | 'session_cancelled';

export interface PlanningAppearance {
  kind: PlanningVisualKind;
  accent: string;
  background: string;
  strikethrough: boolean;
  muted: boolean;
  label: string;
}

/**
 * Code couleur du planning :
 * - Bleu : consultation active (planifiée / réalisée non convertie)
 * - Orange : consultation annulée ou non honorée
 * - Vert : séance de neurofeedback active
 * - Vert barré : séance de neurofeedback annulée
 */
export function planningAppearance(
  session: Pick<Session, 'appointment_type' | 'status' | 'consultation_status' | 'session_number'>
): PlanningAppearance {
  if (isConsultation(session)) {
    const cs = session.consultation_status ?? 'scheduled';
    if (cs === 'cancelled' || cs === 'no_show') {
      return {
        kind: 'consultation_inactive',
        accent: '#D97706',
        background: 'rgba(217, 119, 6, 0.13)',
        strikethrough: false,
        muted: false,
        label: cs === 'no_show' ? 'Consultation · Non honorée' : 'Consultation · Annulée',
      };
    }
    return {
      kind: 'consultation',
      accent: '#2563EB',
      background: 'rgba(37, 99, 235, 0.11)',
      strikethrough: false,
      muted: false,
      label: cs === 'completed_not_converted' ? 'Consultation · Réalisée' : 'Consultation',
    };
  }

  if (session.status === 'cancelled') {
    return {
      kind: 'session_cancelled',
      accent: '#2F7A55',
      background: 'rgba(47, 122, 85, 0.10)',
      strikethrough: true,
      muted: true,
      label: 'Séance annulée',
    };
  }

  return {
    kind: 'session',
    accent: '#2F7A55',
    background: 'rgba(47, 122, 85, 0.13)',
    strikethrough: false,
    muted: false,
    label: session.session_number ? `Séance n°${session.session_number}` : 'Séance',
  };
}
