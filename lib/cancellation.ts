// Version 1.8.0 — annulation d'une résiliation et déblocage du séquestre
// après résiliation. Règles pures et paramétrables par société : aucune
// durée ni condition n'est une règle légale codée en dur. La société règle
// ses paramètres sous sa responsabilité, sans validation métier externe.

export const RESILIATION_NOTICE =
  'Annuler une résiliation restaure le dossier et le lot dans leur état antérieur et reste tracé au journal d’audit avec son motif. Réservé à la DAF ou à l’administrateur une fois la résiliation validée, dans la fenêtre réglée par la société, et uniquement si le lot n’a pas été réengagé. Cette fonction ne remplace pas un notaire, un expert-comptable ni un conseil juridique : la société est responsable de ses paramètres et de la décision.'

export const ESCROW_NOTICE =
  'Le déblocage du séquestre après résiliation passe les fonds en encaissés avec date, motif et auteur tracés au journal d’audit, selon les paramètres de la société. Il ne vaut ni restitution à l’acquéreur ni quittance et ne remplace pas un notaire, un expert-comptable ni un conseil juridique : vérifiez restitutions, indemnité retenue et TVA avec vos conseils, sous la responsabilité de la société.'

export type UndoInput = {
  validatedAt: string | null
  now?: Date
  // Fenêtre réglée par la société, en jours. 0 = annulation d'une
  // résiliation validée interdite.
  windowDays: number
  unitStatus: string
  // Un autre dossier en cours ou une option active sur le lot bloque.
  unitReengaged: boolean
}

export function undoResiliationDecision(input: UndoInput) {
  if (!input.validatedAt)
    return { allowed: true, pending: true, reason: 'Résiliation non validée : abandon encadré' }
  if (input.windowDays <= 0)
    return {
      allowed: false,
      pending: false,
      reason: 'Annulation désactivée par les paramètres de la société (fenêtre à 0 jour)',
    }
  const ageDays =
    ((input.now ?? new Date()).getTime() - Date.parse(input.validatedAt)) / 86_400_000
  if (!(ageDays >= 0) || ageDays > input.windowDays)
    return {
      allowed: false,
      pending: false,
      reason: `Fenêtre d’annulation dépassée (${input.windowDays} jours réglés par la société)`,
    }
  if (input.unitStatus !== 'AVAILABLE' || input.unitReengaged)
    return {
      allowed: false,
      pending: false,
      reason: 'Lot réengagé depuis la résiliation : annulation impossible',
    }
  return { allowed: true, pending: false, reason: 'Dans la fenêtre réglée, lot libre' }
}

// État restauré selon les actes déjà validés avant la résiliation.
export function restoredState(validatedActTypes: string[]) {
  if (validatedActTypes.includes('ACTE_VENTE'))
    return { dealStatus: 'ACTIVE', unitStatus: 'SOLD' } as const
  if (validatedActTypes.includes('COMPROMIS'))
    return { dealStatus: 'ACTIVE', unitStatus: 'COMPROMIS' } as const
  return { dealStatus: 'DRAFT', unitStatus: 'AVAILABLE' } as const
}

export type EscrowReleaseInput = {
  dealStatus: string
  // Paramètres de la société.
  allowedAfterCancel: boolean
  reasonRequiredAfterCancel: boolean
  reason?: string | null
}

export function escrowReleaseDecision(input: EscrowReleaseInput) {
  if (input.dealStatus !== 'CANCELLED')
    return { allowed: true, afterCancel: false, reason: 'Dossier en cours' }
  if (!input.allowedAfterCancel)
    return {
      allowed: false,
      afterCancel: true,
      reason: 'Déblocage après résiliation désactivé par les paramètres de la société',
    }
  if (input.reasonRequiredAfterCancel && (input.reason ?? '').trim().length < 3)
    return {
      allowed: false,
      afterCancel: true,
      reason: 'Motif requis pour débloquer un séquestre après résiliation',
    }
  return { allowed: true, afterCancel: true, reason: 'Déblocage tracé après résiliation' }
}
