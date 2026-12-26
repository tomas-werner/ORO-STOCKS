// Exercice souple : aucun exercice = comportement historique. La clôture
// fige une référence (totaux + empreinte) pour export et affichage ; elle
// ne bloque aucune écriture rétroactive et ne remplace pas un
// expert-comptable. Verrou dur = décision explicite ultérieure.
export const FISCAL_NOTICE =
  "Exercice souple : la clôture fige une référence d'export (totaux et empreinte SHA-256), " +
  "sans bloquer les écritures et sans remplacer un expert-comptable ni un conseil fiscal. " +
  'La société reste responsable de ses périodes, sans validation métier externe.'
export type FiscalStatus = 'OPEN' | 'CLOSED'
export const fiscalStatusLabel: Record<FiscalStatus, string> = { OPEN: 'Ouvert', CLOSED: 'Clôturé (référence)' }
export function validateFiscalYear(input: { label: string; starts_at: string; ends_at: string }) {
  if (input.label.trim().length < 2 || input.label.trim().length > 80) return 'Libellé d’exercice invalide'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.starts_at) || !/^\d{4}-\d{2}-\d{2}$/.test(input.ends_at)) return 'Dates d’exercice invalides'
  if (input.starts_at > input.ends_at) return 'Début d’exercice après la fin'
  const days = (Date.parse(input.ends_at) - Date.parse(input.starts_at)) / 86400000
  if (days > 366 * 2) return 'Exercice supérieur à 2 ans : réduisez-le'
  return null
}
export const overlapsFiscal = (
  a: { starts_at: string; ends_at: string },
  b: { starts_at: string; ends_at: string },
) => a.starts_at <= b.ends_at && b.starts_at <= a.ends_at
export const canonicalFiscalClose = (input: {
  tenant_id: string; label: string; starts_at: string; ends_at: string
  deals_count: number; payments_count: number; agreed_cents: number; paid_cents: number; vat_cents: number
}) => JSON.stringify(input)
