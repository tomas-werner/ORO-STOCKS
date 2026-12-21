import './globals.css'
import type { Metadata } from 'next'
export const metadata: Metadata = {
  title: 'ORO STOCKS | Gestion immobilière',
  description: 'Stock immobilier et suivi des dossiers notariés',
  robots: { index: false, follow: false },
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  )
}
