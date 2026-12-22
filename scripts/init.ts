import { address } from '../lib/server/pairing'
import { initCompany, ownerTx } from './database'
import { z } from 'zod'
const email = address.parse(process.env.ADMIN_EMAIL)
const name = z.string().trim().min(2).parse(process.env.COMPANY_NAME)
await ownerTx((tx) => initCompany(tx, name, email))
console.log(
  'Société initialisée. Compte administrateur créé. Associer le premier appareil en mode partagé.',
)
