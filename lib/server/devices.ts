import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { devices, users } from '../../db/schema'
import { allow, check } from '../shared'
import { verifyCode } from './pairing'
import type { Tx, Actor } from './db'

export async function approve(tx: Tx, actor: Actor, id: string, code: string, label: string) {
  allow(actor.role)
  const t = actor.tenant_id
  const [user] = await tx
    .select()
    .from(users)
    .where(and(eq(users.tenant_id, t), eq(users.id, id), eq(users.is_active, true)))
    .for('update')
  check(user, 'Compte inactif ou inconnu', 403)
  const { fingerprint, issued } = verifyCode(user.email, code)
  const match = and(
    eq(devices.tenant_id, t),
    eq(devices.user_id, id),
    eq(devices.fingerprint, fingerprint),
  )
  const previous = await tx.select().from(devices).where(match)
  check(
    !previous.some((d) => d.revoked_at && Date.parse(d.revoked_at) >= Date.parse(issued)),
    'Code antérieur à la révocation. Attendez la minute suivante puis générez un nouveau code.',
    409,
  )
  check(
    !previous.some((d) => !d.revoked_at && Date.parse(d.expires_at) > Date.now()),
    'Cet appareil est déjà autorisé.',
    409,
  )
  await tx
    .update(devices)
    .set({ revoked_at: sql`clock_timestamp()` })
    .where(and(match, isNull(devices.revoked_at)))
  return (
    await tx
      .insert(devices)
      .values({ tenant_id: t, user_id: id, label, fingerprint })
      .returning({ id: devices.id })
  )[0]
}
export async function revoke(tx: Tx, actor: Actor, id: string) {
  allow(actor.role)
  const [row] = await tx
    .update(devices)
    .set({ revoked_at: sql`clock_timestamp()` })
    .where(
      and(
        eq(devices.tenant_id, actor.tenant_id),
        eq(devices.id, id),
        isNull(devices.revoked_at),
        gt(devices.expires_at, sql`now()`),
      ),
    )
    .returning({ id: devices.id })
  check(row, 'Appareil introuvable ou déjà révoqué', 409)
  return row
}
