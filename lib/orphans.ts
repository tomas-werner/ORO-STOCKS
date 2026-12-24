// Lot 8 — nettoyage d'orphelins encadré. Jamais automatique : seule une
// demande explicite d'un administrateur, avec motif et confirmation tapée,
// peut supprimer un fichier du rapport d'orphelins. Un fichier encore
// référencé en base est toujours refusé.
export const ORPHAN_CONFIRMATION = 'SUPPRIMER'
export const ORPHAN_NOTICE =
  "Nettoyage encadré : aucune suppression automatique. Administrateur uniquement, " +
  'motif obligatoire, confirmation « SUPPRIMER » tapée, re-vérification des références ' +
  'en base juste avant suppression, journal d’audit. Rapprochez chaque fichier des actes ' +
  'avant de confirmer ; la société est responsable de sa décision.'
export function orphanCleanupDecision(input: {
  role: string; enabled: boolean; publicIds: string[]; referenced: string[]
  reason?: string; confirmation?: string
}): { allowed: boolean; reason: string; ids: string[] } {
  const ids = [...new Set(input.publicIds.map((s) => s.trim()).filter(Boolean))]
  const no = (reason: string) => ({ allowed: false, reason, ids })
  if (!input.enabled) return no('Nettoyage des orphelins désactivé dans les paramètres de la société')
  if (input.role !== 'ADMIN') return no('Réservé aux administrateurs de la société')
  if (!ids.length) return no('Aucun fichier sélectionné depuis le rapport d’orphelins')
  if (ids.length > 100) return no('100 fichiers maximum par nettoyage encadré')
  if (!input.reason || input.reason.trim().length < 8) return no('Motif obligatoire (8 caractères minimum)')
  if (input.confirmation !== ORPHAN_CONFIRMATION) return no('Confirmation « SUPPRIMER » requise, tapée exactement')
  const refs = new Set(input.referenced)
  const stillUsed = ids.filter((id) => refs.has(id))
  if (stillUsed.length) return no('Fichier(s) encore référencé(s) en base, suppression refusée : ' + stillUsed.join(', '))
  if (ids.some((id) => !id.startsWith('immo/'))) return no('Seuls les fichiers du préfixe immo/ du rapport peuvent être nettoyés')
  return { allowed: true, reason: 'ok', ids }
}
