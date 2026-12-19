export type Role = 'admin' | 'manager';
export type SessionStatus = 'scheduled' | 'completed' | 'cancelled';
export type AppointmentType = 'consultation' | 'session';
export type ConsultationStatus =
  | 'scheduled'
  | 'cancelled'
  | 'no_show'
  | 'completed_not_converted'
  | 'converted';
export type DisplayStatus = 'upcoming' | 'past' | 'completed' | 'cancelled';
export type KycFieldType = 'text' | 'textarea' | 'number' | 'date' | 'select' | 'checkbox';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}

/** Keys "1" (Monday) to "7" (Sunday), ISO weekday. */
export type OpeningHours = Record<string, DayHours>;

export interface CentreSettings {
  centre_name: string;
  welcome_message: string;
  timezone: string;
  default_session_minutes: number;
  min_gap_minutes: number;
  slot_step_minutes: number;
  opening_hours: OpeningHours;
  currency_label: string;
  phone_country_code: string;
  legal_name: string;
  legal_address: string;
  legal_phone: string;
  legal_email: string;
  legal_ice: string;
  legal_if: string;
  legal_rc: string;
  legal_patente: string;
  legal_cnss: string;
  invoice_tva_rate: number;
  invoice_tva_mention: string;
  invoice_footer: string;
  pack_coverage_rule?: 'fifo' | 'full';
  individual_session_billing?: boolean;
  updated_at?: string;
}

export interface Box {
  id: string;
  name: string;
  color: string;
  sort_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface BoxBlock {
  id: string;
  box_id: string | null;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  created_at?: string;
}

export interface KycField {
  id: string;
  section_id: string;
  label: string;
  field_type: KycFieldType;
  options: string[];
  placeholder: string | null;
  is_required: boolean;
  sort_order: number;
  is_active: boolean;
}

export interface KycSection {
  id: string;
  title: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  fields: KycField[];
}

export type CustomFieldValue = string | number | boolean | null;

export type Gender = 'male' | 'female';

export interface Client {
  id: string;
  code: string;
  source_id: string | null;
  first_name: string;
  last_name: string;
  gender: Gender | null;
  date_of_birth: string | null;
  city: string;
  country: string;
  phone: string;
  email: string;
  address_line: string | null;
  postal_code: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  notes: string | null;
  custom_fields: Record<string, CustomFieldValue>;
  created_at: string;
  updated_at: string;
}

export type ClientInput = Omit<Client, 'id' | 'code' | 'created_at' | 'updated_at'>;

export interface AcquisitionSource {
  id: string;
  label: string;
  sort_order: number;
  is_active: boolean;
}

export type ClientStatus = 'active' | 'inactive';
export type StatusMode = ClientStatus | 'auto';

export interface ClientStatusInfo {
  client_id: string;
  status: ClientStatus;
  is_override: boolean;
  reason: string;
}

export interface ClientStatusChange {
  id: string;
  client_id: string;
  mode: StatusMode;
  effective_date: string;
  reason: string | null;
  created_at: string;
}

export interface Pack {
  id: string;
  name: string;
  description: string | null;
  reference_price: number;
  session_count: number;
  sort_order: number;
  is_active: boolean;
}

export type PaymentMethod = 'especes' | 'carte' | 'virement' | 'cheque' | 'autre';

export type ChargePaymentMethod = 'caisse' | 'carte_bancaire' | 'application_bancaire';

export interface Charge {
  id: string;
  spent_on: string;
  label: string;
  amount: number;
  payment_method: ChargePaymentMethod;
  category: string | null;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type ChargeInput = Pick<
  Charge,
  'spent_on' | 'label' | 'amount' | 'payment_method' | 'category' | 'reference' | 'notes'
>;

export interface PackPayment {
  id: string;
  client_pack_id: string;
  amount: number;
  paid_on: string;
  method: PaymentMethod;
  note: string | null;
  receipt_number: string;
  created_at: string;
}

export type InvoiceStatus = 'issued' | 'cancelled';

/** Everything is copied when the invoice is issued, so it never changes afterwards. */
export interface Invoice {
  id: string;
  number: string;
  client_pack_id: string | null;
  client_id: string | null;
  client_code: string;
  issued_on: string;
  seller: {
    name: string;
    centre_name: string;
    address: string;
    phone: string;
    email: string;
    ice: string;
    if: string;
    rc: string;
    patente: string;
    cnss: string;
    tva_mention: string;
    footer: string;
  };
  billed_name: string;
  billed_company: string | null;
  billed_ice: string | null;
  billed_address: string | null;
  /** Amounts include VAT; `discount` is the reduction from the reference price. */
  lines: { label: string; detail: string; quantity: number; amount: number; reference_price: number; discount: number }[];
  total_ht: number;
  tva_rate: number;
  tva_amount: number;
  total_ttc: number;
  paid_amount: number;
  payments: { receipt_number: string; paid_on: string; amount: number; method: PaymentMethod }[];
  currency: string;
  notes: string | null;
  status: InvoiceStatus;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
}

export type ClientPackStatus = 'active' | 'abandoned';

/** A pack sold to a client, with usage and balance computed by the database. */
export interface ClientPack {
  id: string;
  client_id: string;
  pack_id: string | null;
  pack_name: string;
  reference_price: number;
  session_count: number;
  offered_sessions: number;
  transferred_out_sessions: number;
  forfeited_sessions: number;
  agreed_price: number;
  sold_on: string;
  notes: string | null;
  status: ClientPackStatus;
  abandoned_at: string | null;
  abandoned_by: string | null;
  abandoned_reason: string | null;
  origin_client_pack_id: string | null;
  origin_transfer_id: string | null;
  created_at: string;
  total_sessions: number;
  booked_sessions: number;
  used_sessions: number;
  paid_amount: number;
  waived_amount: number;
  remaining_amount: number;
  last_paid_on: string | null;
}

/** Write-off recorded separately from pack_payments (does not affect collected revenue). */
export interface PackWaiver {
  id: string;
  client_pack_id: string;
  amount: number;
  reason: string;
  waived_on: string;
  created_by: string | null;
  created_at: string;
}

export interface PackSessionTransfer {
  id: string;
  from_client_pack_id: string;
  to_client_pack_id: string;
  from_client_id: string;
  to_client_id: string;
  session_count: number;
  transferred_on: string;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export type MessageKind = 'confirmation' | 'reminder' | 'birthday' | 'broadcast';
export type MessageChannel = 'whatsapp' | 'email';
export type MessageLanguage = 'fr' | 'ar' | 'en';

/** French texts use the base columns; Arabic and English use the suffixed ones. */
export interface MessageTemplate {
  id: string;
  kind: MessageKind;
  title: string;
  body: string;
  email_subject: string | null;
  email_body: string | null;
  body_ar: string | null;
  body_en: string | null;
  email_subject_ar: string | null;
  email_subject_en: string | null;
  email_body_ar: string | null;
  email_body_en: string | null;
  sort_order: number;
  is_active: boolean;
}

export type ActivityKind = 'neurofeedback' | 'accompagnement' | 'other';

export interface Activity {
  id: string;
  code: string;
  name: string;
  kind: ActivityKind;
  requires_subtype: boolean;
  practitioner_optional: boolean;
  consultation_billable: boolean;
  default_consultation_price: number;
  default_consultation_minutes: number;
  default_session_minutes: number;
  default_session_price: number | null;
  sort_order: number;
  is_active: boolean;
}

export interface ActivitySubtype {
  id: string;
  activity_id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export type PractitionerGender = 'male' | 'female';
export type PrestationKind = 'consultation' | 'session_individual' | 'session_pack';
export type CompensationMode = 'percent' | 'fixed';
export type SettlementMethod = 'especes' | 'cheque' | 'virement';
export type PayStatus = 'unassigned' | 'not_done' | 'awaiting_client' | 'payable' | 'settled';
export type DocumentKind = 'cv' | 'diploma' | 'certificate' | 'contract' | 'other';

export interface Practitioner {
  id: string;
  gender: PractitionerGender | null;
  last_name: string;
  first_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  profession: string | null;
  specialties: string | null;
  qualifications: string | null;
  availability: string | null;
  started_on: string | null;
  ended_on: string | null;
  is_active: boolean;
  admin_notes?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PractitionerRate {
  id: string;
  practitioner_id: string;
  prestation_kind: PrestationKind;
  mode: CompensationMode;
  value: number;
}

export interface PractitionerScope {
  id: string;
  practitioner_id: string;
  activity_id: string;
  subtype_id: string | null;
}

export interface PractitionerDocument {
  id: string;
  practitioner_id: string;
  kind: DocumentKind;
  file_name: string;
  storage_path: string;
  mime_type: string | null;
  created_at: string;
}

export interface PractitionerSettlement {
  id: string;
  practitioner_id: string;
  paid_on: string;
  amount: number;
  method: SettlementMethod;
  reference: string | null;
  comment: string | null;
  created_by: string | null;
  created_at: string;
}

export interface CompensationRow {
  session_id: string;
  practitioner_id: string | null;
  client_id: string;
  starts_at: string;
  appointment_type: AppointmentType;
  activity_id: string;
  subtype_id: string | null;
  status: SessionStatus;
  consultation_status: ConsultationStatus | null;
  prestation_kind: PrestationKind | null;
  client_amount: number | null;
  compensation_amount: number | null;
  mode: CompensationMode | null;
  rate_value: number | null;
  settled: boolean | null;
  client_covered: boolean;
  pay_status: PayStatus;
}

export interface AppointmentPayment {
  id: string;
  session_id: string;
  amount: number;
  paid_on: string;
  method: PaymentMethod;
  note: string | null;
  receipt_number: string;
  created_at: string;
}

export interface ConfidentialReport {
  id: string;
  session_id: string;
  client_id: string;
  practitioner_id: string | null;
  body: string;
  recommendations: string | null;
  created_at: string;
  updated_at: string;
}

export interface Session {
  id: string;
  client_id: string;
  box_id: string;
  starts_at: string;
  duration_minutes: number;
  status: SessionStatus;
  appointment_type: AppointmentType;
  consultation_status: ConsultationStatus | null;
  converted_at: string | null;
  converted_by: string | null;
  session_number: number | null;
  gap_override: boolean;
  notes: string | null;
  activity_id: string;
  subtype_id: string | null;
  practitioner_id: string | null;
  client_price: number | null;
  created_at: string;
}

export interface SessionWithRelations extends Session {
  client: Pick<Client, 'id' | 'code' | 'first_name' | 'last_name' | 'phone'> | null;
  box: Pick<Box, 'id' | 'name' | 'color' | 'is_active'> | null;
  activity: Pick<Activity, 'id' | 'code' | 'name' | 'kind'> | null;
  subtype: Pick<ActivitySubtype, 'id' | 'name'> | null;
  practitioner: Pick<Practitioner, 'id' | 'first_name' | 'last_name'> | null;
  has_assessment?: boolean;
}

export interface SessionInput {
  client_id: string;
  box_id: string;
  starts_at: string;
  duration_minutes: number;
  appointment_type?: AppointmentType;
  consultation_status?: ConsultationStatus | null;
  notes?: string | null;
  gap_override?: boolean;
  activity_id?: string;
  subtype_id?: string | null;
  practitioner_id?: string | null;
  client_price?: number | null;
}

export interface SlotIssue {
  code: string;
  level: 'error' | 'warning';
  message: string;
}

export interface QuestionnaireDifficulty {
  id: string;
  theme_id: string;
  label: string;
  sort_order: number;
  is_active: boolean;
}

export interface QuestionnaireTheme {
  id: string;
  emoji: string;
  title: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  difficulties: QuestionnaireDifficulty[];
}

export interface Assessment {
  id: string;
  client_id: string;
  session_id: string;
  selected_themes: string[];
  submitted_at: string;
  created_at: string;
}

export interface AssessmentResponse {
  id: string;
  assessment_id: string;
  theme_id: string;
  theme_title: string;
  theme_emoji: string;
  difficulty_id: string;
  difficulty_label: string;
  score: number;
}

export interface AssessmentFormState {
  selectedThemes: string[];
  selectedDifficulties: Record<string, boolean>;
  scores: Record<string, number>;
}

export interface AuditEntry {
  id: number;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  label: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface SessionHistoryPoint {
  sessionId: string;
  sessionNumber: number;
  sessionDate: string;
  score: number;
  isFirstAppearance: boolean;
  isBaseline?: boolean;
}

export interface DifficultyEvolution {
  difficultyId: string;
  themeId: string;
  label: string;
  themeEmoji: string;
  themeTitle: string;
  firstSessionNumber: number;
  firstSessionDate: string;
  history: SessionHistoryPoint[];
  debut?: number;
  seance10?: number;
  seance20?: number;
  latest?: number;
  improvement: number;
  measuredAtBaseline?: boolean;
}

export interface ThemeEvolution {
  themeId: string;
  emoji: string;
  title: string;
  firstSessionNumber: number;
  firstSessionDate: string;
  difficultyCount: number;
  measuredAtBaseline?: boolean;
}

export interface ClientEvolutionData {
  difficulties: DifficultyEvolution[];
  themes: ThemeEvolution[];
  baselineSessionNumber: number;
  maxSessionNumber: number;
  totalSessions: number;
}
