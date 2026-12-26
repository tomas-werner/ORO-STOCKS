import './globals.css'
import type { Metadata } from 'next'
export const metadata: Metadata = {
  title: 'ORO-STOCKS | Gestion immobilière',
  description: 'Stock immobilier et suivi des dossiers notariés',
  robots: { index: false, follow: false },
}
// Thème avant premier rendu : choix enregistré, sinon préférence système.
const themeInit = `try{var t=localStorage.getItem('oro-theme');if(t!=='dark'&&t!=='light')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t}catch(e){}`
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        {children}
      </body>
    </html>
  )
}
