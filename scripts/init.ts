import { initCompany, ownerTx } from './database'
import { z } from 'zod'
const email = z
  .email()
  .toLowerCase()
  .refine((e) => e.endsWith('@gmail.com'))
  .parse(process.env.ADMIN_EMAIL)
const name = z.string().trim().min(2).parse(process.env.COMPANY_NAME)
await ownerTx((tx) => initCompany(tx, name, email))
console.log('Société initialisée. Connexion Google de l’administrateur autorisée.')
