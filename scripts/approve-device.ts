import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { context } from '../lib/server/db'
import { ownerTx } from './database'
import { address } from '../lib/server/pairing'
import { Fault, check } from '../lib/shared'
import { approve } from '../lib/server/devices'
import { sql } from 'drizzle-orm'
const input = createInterface({ input: stdin, output: stdout })
try {
  const email = address.parse(process.env.ADMIN_EMAIL)
  const company = process.env.COMPANY_NAME?.trim()
  check(
    company && process.env.DIRECT_URL && process.env.AUTH_SECRET,
    'Vérifier la société, le compte et la configuration serveur.',
  )
  const code = await input.question('Code affiché sur votre navigateur administrateur : ')
  await ownerTx(async (tx) => {
    await tx.execute(sql`select set_config('app.email',${email},true)`)
    const rows = await tx.execute<{ id: string; tenant_id: string }>(
      sql`select id,tenant_id from users where email=${email} and is_active and role='ADMIN'`,
    )
    for (const user of rows.rows) {
      await context(tx, user.tenant_id, user.id)
      const org = await tx.execute(
        sql`select id from tenants where id=${user.tenant_id} and name=${company}`,
      )
      if (!org.rows.length) continue
      await approve(
        tx,
        { ...user, email, name: 'Administration', role: 'ADMIN' },
        user.id,
        code,
        'Poste administrateur',
      )
      return
    }
    throw new Fault('Aucun administrateur actif pour cette société.')
  })
  console.log('Appareil de l’administrateur autorisé. Vous pouvez vous connecter.')
} catch (e) {
  console.error(e instanceof Fault ? e.message : 'Échec. Vérifier la configuration et les migrations.')
  process.exitCode = 1
} finally {
  input.close()
}
