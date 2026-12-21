'use client'
import { useEffect, useState } from 'react'
import { signIn, signOut } from 'next-auth/react'
import Workspace from './Workspace'
import { Logo } from './context'
import { LockKeyhole } from 'lucide-react'
export default function Client({
  demo,
  configured,
  persistent,
}: {
  demo: boolean
  configured: boolean
  persistent: boolean
}) {
  const [denied, setDenied] = useState(false),
    [logged, setLogged] = useState(false)
  useEffect(() => {
    setDenied(new URLSearchParams(location.search).has('error'))
    if (configured)
      fetch('/api/auth/session', { cache: 'no-store' })
        .then((r) => r.json())
        .then((s) => setLogged(!!s?.user))
        .catch(() => setDenied(true))
  }, [configured])
  if (demo || logged)
    return <Workspace persistent={persistent} demo={demo} logout={() => signOut({ callbackUrl: '/' })} />
  return (
    <main className="login">
      <div className="panel">
        <Logo />
        <h1>Espace de gestion</h1>
        <p>Accédez au stock immobilier et au suivi notarial de votre société.</p>
        {denied && (
          <p role="alert" className="error">
            Connexion refusée. Vérifiez que le compte Gmail est actif et autorisé.
          </p>
        )}
        {configured ? (
          <button className="btn primary w-full" onClick={() => signIn('google', { callbackUrl: '/' })}>
            Se connecter avec Google
          </button>
        ) : (
          <p className="notice">
            Connexion à configurer. Consultez le guide de démarrage ou lancez <b>npm run demo</b> pour la
            visite locale.
          </p>
        )}
        <small className="flex items-center gap-2">
          <LockKeyhole size={15} /> Accès réservé aux comptes autorisés
        </small>
      </div>
    </main>
  )
}
