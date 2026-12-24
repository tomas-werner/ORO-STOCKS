export class Fault extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function check(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new Fault(message, status)
}
export const roles = ['ADMIN', 'DAF', 'JURIDIQUE', 'COMPTABLE', 'COMMERCIAL'] as const
export const kinds = ['Appartement', 'Commerce', 'Parking'] as const
export const stages = ['COMPROMIS', 'ACTE_VENTE', 'EXPEDITION', 'RESILIATION'] as const
export const scopes = ['units', 'deals', 'notary_acts'] as const
export const types = ['TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'SELECT'] as const
export const labels: Record<string, string> = {
  AVAILABLE: 'Disponible',
  DRAFT: 'Brouillon',
  ACTIVE: 'En cours',
  CANCELLED: 'Résilié',
  COMPROMIS: 'Compromis',
  SOLD: 'Vendu',
  CLOSED: 'Clôturé',
  ACTE_VENTE: 'Acte de vente',
  EXPEDITION: 'Expédition',
  RESILIATION: 'Résiliation',
  FREE: 'Libre',
  MORTGAGED: 'Hypothéqué',
  REQUESTED: 'Mainlevée demandée',
  RELEASED: 'Mainlevée reçue',
  ADMIN: 'Administrateur',
  DAF: 'Direction financière',
  JURIDIQUE: 'Juridique',
  COMPTABLE: 'Comptable',
  COMMERCIAL: 'Commercial',
  units: 'Lots',
  deals: 'Dossiers',
  notary_acts: 'Actes',
  clients: 'Acquéreurs',
  payments: 'Paiements',
  users: 'Comptes',
  access_devices: 'Appareils',
  projects: 'Projets',
  encumbrances: 'Hypothèques',
  notaries: 'Notaires',
  saved_views: 'Vues',
  custom_field_definitions: 'Colonnes',
  TEXT: 'Texte',
  NUMBER: 'Nombre',
  DATE: 'Date',
  BOOLEAN: 'Oui / Non',
  SELECT: 'Liste',
  reserved: 'Réservé',
  ACTIVE_OPTION: 'Option en cours',
  CONVERTED: 'Convertie en dossier',
  EXPIRED: 'Expirée',
  WAITING: 'En attente',
  OFFERED: 'Lot proposé',
  ACCEPTED: 'Acceptée',
  DECLINED: 'Refusée',
  PREPARED: 'Préparée',
  DISCARDED: 'Abandonnée',
  NOTARY_REMINDER: 'Relance notaire',
  reservation_options: 'Options',
  waitlist_entries: 'Liste d’attente',
  prepared_notifications: 'Relances préparées',
  business_settings: 'Règles de vente',
  PLANNED: 'Prévu',
  CALLED: 'Appelé',
  REACHED: 'Atteint',
  ISSUED: 'Émis',
  TO_REQUEST: 'À demander',
  REGISTERED: 'Inscrite',
  NOT_APPLICABLE: 'Sans objet',
  SIGNING: 'Signature',
  MILESTONE: 'Jalon chantier',
  DELIVERY: 'Livraison',
  MANUAL: 'Manuel',
  vefa_profiles: 'Profils VEFA',
  vefa_profile_lines: 'Lignes VEFA',
  project_compliance: 'Permis & garantie',
  construction_milestones: 'Jalons chantier',
  deal_installments: 'Échéancier VEFA',
  fund_calls: 'Appels de fonds',
  prenotations: 'Prénotations',
  IN_PORTFOLIO: 'En portefeuille',
  REMITTED: 'Remis en banque',
  CLEARED: 'Encaissé',
  UNPAID: 'Impayé',
  DEPOSITED: 'Déposée',
  SETTLED: 'Réglée',
  CHEQUE: 'Chèque',
  EFFET: 'Effet',
  cheques: 'Chèques & effets',
  bank_remittances: 'Remises en banque',
  MOTHER_ONLY: 'TF mère seul',
  SPLIT_REQUESTED: 'Éclatement demandé',
  SPLIT_REGISTERED: 'TF individuel créé',
  TRANSFERRED: 'Transféré à l’acquéreur',
  unit_titles: 'Suivi TF',
  title_events: 'Événements fonciers',
  document_templates: 'Modèles de documents',
  generated_documents: 'Documents générés',
  portal_access: 'Accès portail',
  portal_requests: 'Demandes portail',
  privacy_consents: 'Consentements',
  FUND_CALL: 'Appel de fonds',
  PAYMENT_RECEIPT: 'Reçu de paiement',
  BALANCE_STATEMENT: 'Relevé de solde',
  RESERVATION_CONFIRMATION: 'Confirmation de réservation',
  CUSTOM: 'Document libre',
  FR: 'Français',
  AR: 'Arabe',
  BILINGUAL: 'Bilingue FR/AR',
  ISSUED_DOC: 'Émis',
  SAV: 'SAV',
  DOCUMENT: 'Document',
  QUESTION: 'Question',
  OTHER: 'Autre',
  OPEN: 'Ouverte',
  IN_PROGRESS: 'En traitement',
  RESOLVED: 'Résolue',
  GRANTED: 'Accordé',
  WITHDRAWN: 'Retiré',
  SALE_MANAGEMENT: 'Gestion de la vente',
  PORTAL: 'Portail acquéreur',
  DOCUMENT_SHARING: 'Partage de documents',
  MARKETING: 'Informations commerciales',
  REVOKED: 'Révoqué',
  pending: 'En signature',
  waiting: 'Non reçu',
  received: 'Reçu',
  late: 'En retard',
}
export const label = (s: string) => labels[s] || s
export function can(role: string, ...permitted: string[]) {
  return role === 'ADMIN' || permitted.includes(role)
}
export function allow(role: string, ...permitted: string[]) {
  check(can(role, ...permitted), 'Droits insuffisants', 403)
}
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Africa/Casablanca',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
export const dateFR = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—')
export const fmt = (n: number | string) =>
  Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replaceAll('\u202f', '\u00a0')
export const money = (n: number | string) => fmt(n) + ' DH'
export function receipt(
  a: {
    received_at: string | null
    signed_at: string | null
    reminded_at: string | null
    sent_at: string
  },
  day = today(),
  reminderDays = 30,
) {
  const age = Math.max(
    0,
    Math.floor((Date.parse(day) - Date.parse(a.reminded_at || a.sent_at)) / 86400000),
  )
  return {
    state: a.received_at ? 'received' : a.signed_at ? 'waiting' : 'pending',
    age: a.received_at ? 0 : age,
    late: !a.received_at && age > reminderDays,
  }
}
export const asCents = (n: string | number) => Math.round(Number(n) * 100)
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

// Règles paramétrables par société (lots 2, 4 et 5 : vente, encaissement,
// portail acquéreur, alertes foncières, notice loi 09-08). Ces valeurs par défaut
// sont des réglages de départ modifiables dans les paramètres, pas des
// règles légales : les durées réelles relèvent de la politique commerciale
// et, pour les relances, de la relation avec l'étude notariale.
export const defaultSettings = {
  cheque_due_alert_days: 7,
  remittance_settlement_days: 10,
  recovery_alert_days: 30,
  portal_access_days: 90,
  title_alert_days: 30,
  privacy_notice_version: '1.0',
  // Version 1.8.0 : fenêtre d'annulation d'une résiliation validée
  // (0 = interdite) et déblocage du séquestre après résiliation.
  resiliation_undo_days: 30,
  escrow_release_after_cancel: true,
  escrow_release_reason_required: true,
  // Lot 8 (1.9.0) : centre d'alertes interne, exports comptables,
  // nettoyage d'orphelins encadré. Paramètres société, aucun envoi externe.
  alert_horizon_days: 14,
  option_alert_days: 3,
  accounting_export_label: 'Journal comptable ORO-STOCKS',
  orphan_cleanup_enabled: true,
  option_days: 7,
  option_max_days: 30,
  waitlist_offer_days: 3,
  notary_reminder_days: 30,
  notary_reminder_subject: 'Relance — {acte} du lot {lot} ({projet})',
  notary_reminder_template:
    'Bonjour {notaire},\n\nNous revenons vers vous au sujet de l’acte « {acte} » du lot {lot} ({projet}), acquéreur {acquereur}, transmis le {envoi} et en attente depuis {jours} jours.\nPourriez-vous nous indiquer son avancement et la date de retour prévue ?\n\nMerci par avance.',
}
export const templateKeys = ['notaire', 'lot', 'projet', 'acte', 'acquereur', 'envoi', 'jours'] as const
export function renderTemplate(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole,
  )
}
export function unknownTemplateKeys(template: string) {
  return [...template.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .filter((k) => !(templateKeys as readonly string[]).includes(k))
}
