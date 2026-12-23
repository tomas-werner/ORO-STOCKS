import pg from 'pg'
import { v2 as cloud } from 'cloudinary'
import { orphanReport } from '../lib/production'

// Rapport d'orphelins en lecture seule. Aucune suppression automatique :
// la suppression d'un fichier Cloudinary reste une décision explicite,
// journalisée hors de ce script, après rapprochement avec les actes.
const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error('DATABASE_URL requis')
const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10000 })
await client.connect()
try {
  await client.query('BEGIN READ ONLY')
  const rows = await client.query(
    `select cloudinary_public_id as id from notary_acts
     where cloudinary_public_id is not null`,
  )
  await client.query('ROLLBACK')
  const referenced = rows.rows.map((r) => r.id as string)
  let stored: string[] = []
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env
  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
    cloud.config({
      cloud_name: CLOUDINARY_CLOUD_NAME,
      api_key: CLOUDINARY_API_KEY,
      api_secret: CLOUDINARY_API_SECRET,
      secure: true,
    })
    let cursor: string | undefined
    do {
      const page = await cloud.api.resources({
        resource_type: 'raw',
        type: 'authenticated',
        prefix: 'immo/',
        max_results: 500,
        next_cursor: cursor,
      })
      stored.push(...page.resources.map((r: { public_id: string }) => r.public_id))
      cursor = page.next_cursor
    } while (cursor)
  } else {
    console.log('Cloudinary non configuré : rapport limité aux références en base.')
  }
  console.log(JSON.stringify(orphanReport(referenced, stored), null, 2))
} finally {
  await client.end()
}
