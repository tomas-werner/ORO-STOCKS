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
) {
  const age = Math.max(
    0,
    Math.floor((Date.parse(day) - Date.parse(a.reminded_at || a.sent_at)) / 86400000),
  )
  return {
    state: a.received_at ? 'received' : a.signed_at ? 'waiting' : 'pending',
    age: a.received_at ? 0 : age,
    late: !a.received_at && age > 30,
  }
}
export const asCents = (n: string | number) => Math.round(Number(n) * 100)
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
