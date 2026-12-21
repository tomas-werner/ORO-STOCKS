import 'dotenv/config'
import { mkdir } from 'node:fs/promises'
import { seed } from './fixtures'
const dir = '.local/pdf'
await mkdir(dir, { recursive: true })
await seed(dir)
console.log('Données fictives insérées dans oro_stocks_demo. Comptes sans connexion Google réelle.')
