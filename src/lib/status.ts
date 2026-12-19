import type { ActivityKind, ConsultationStatus, DisplayStatus, Session } from '@/lib/types';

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
  | 'consultation_accompagnement'
  | 'consultation_inactive'
  | 'session'
  | 'session_accompagnement'
  | 'session_cancelled'
  | 'session_accompagnement_cancelled';

export interface PlanningAppearance {
  kind: PlanningVisualKind;
  accent: string;
  background: string;
  strikethrough: boolean;
  muted: boolean;
  label: string;
}

function isAccompaniment(kind?: ActivityKind | null) {
  return kind === 'accompagnement' || kind === 'other';
}

/**
 * Code couleur du planning :
 * - Bleu : consultation Neurofeedback
 * - Vert : séance Neurofeedback
 * - Mauve : consultation Accompagnement personnel
 * - Rose : séance Accompagnement personnel
 * - Orange : consultation annulée ou non honorée
 * - Barré : séance annulée (vert ou rose selon l'activité)
 */
export function planningAppearance(
  session: Pick<Session, 'appointment_type' | 'status' | 'consultation_status' | 'session_number'> & {
    activity?: { kind?: ActivityKind | null } | null;
  }
): PlanningAppearance {
  const accomp = isAccompaniment(session.activity?.kind);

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
    if (accomp) {
      return {
        kind: 'consultation_accompagnement',
        accent: '#7C3AED',
        background: 'rgba(124, 58, 237, 0.12)',
        strikethrough: false,
        muted: false,
        label: cs === 'completed_not_converted' ? 'Consultation · Réalisée' : 'Consultation',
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
      kind: accomp ? 'session_accompagnement_cancelled' : 'session_cancelled',
      accent: accomp ? '#DB2777' : '#2F7A55',
      background: accomp ? 'rgba(219, 39, 119, 0.10)' : 'rgba(47, 122, 85, 0.10)',
      strikethrough: true,
      muted: true,
      label: 'Séance annulée',
    };
  }

  if (accomp) {
    return {
      kind: 'session_accompagnement',
      accent: '#DB2777',
      background: 'rgba(219, 39, 119, 0.12)',
      strikethrough: false,
      muted: false,
      label: 'Séance',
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
