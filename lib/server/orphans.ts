import { v2 as cloud } from 'cloudinary'
import { Fault } from '../shared'
// Suppression effective des orphelins, appelée uniquement après la décision
// encadrée (admin, motif, confirmation, re-vérification des références).
// Jamais automatique, jamais planifiée. Sans Cloudinary configuré : refus.
export async function cleanupOrphans(publicIds: string[]): Promise<string[]> {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET)
    throw new Fault('Cloudinary non configuré : nettoyage impossible, aucun fichier supprimé', 503)
  cloud.config({ cloud_name: CLOUDINARY_CLOUD_NAME, api_key: CLOUDINARY_API_KEY, api_secret: CLOUDINARY_API_SECRET, secure: true })
  const deleted: string[] = []
  for (const id of publicIds) {
    const result = await cloud.uploader.destroy(id, { resource_type: 'raw', type: 'authenticated', invalidate: true })
    if (result?.result === 'ok' || result?.result === 'not found') deleted.push(id)
    else throw new Fault('Suppression refusée par le stockage pour ' + id + ' ; arrêt du nettoyage', 502)
  }
  return deleted
}
