'use client'
import { useEffect, useState } from 'react'
import { signIn, signOut } from 'next-auth/react'
import dynamic from 'next/dynamic'
const Workspace = dynamic(() => import('./Workspace'))
import { Logo } from './context'
import { LockKeyhole, ArrowRight, Copy } from 'lucide-react'
import type { Mode } from '../lib/server/mode'

export default function Client({ mode }: { mode: Mode }) {
  const [email, setEmail] = useState(''),
    [error, setError] = useState(''),
    [code, setCode] = useState(''),
    [totp, setTotp] = useState(''),
    [busy, setBusy] = useState(false),
    [logged, setLogged] = useState(false),
    [copied, setCopied] = useState(false)
  useEffect(() => {
    if (new URLSearchParams(location.search).has('error'))
      setError('Accès refusé. Contactez votre administrateur.')
    if (mode !== 'off' && mode !== 'demo')
      fetch('/api/auth/session', { cache: 'no-store' })
        .then((r) => r.json())
        .then((s) => setLogged(!!s?.user))
        .catch(() => setError('Session indisponible. Réessayez.'))
  }, [mode])
  async function connect(pairOnly = false) {
    if (busy) return
    setError('')
    setBusy(true)
    setCopied(false)
    try {
      if (!pairOnly) {
        const response = await signIn('oro', { redirect: false, email, totp, callbackUrl: '/' })
        if (response?.ok && !response.error) {
          setLogged(true)
          return
        }
        if (mode === 'local') {
          setError(
            'Adresse inconnue ou inactive, ou code d’authentification manquant ou invalide si le second facteur est activé.',
          )
          return
        }
      }
      const result = await fetch('/api/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ORO STOCKS' },
        body: JSON.stringify({ email }),
      })
      if (!result.ok) throw Error()
      setCode((await result.json()).code)
      if (code && !pairOnly)
        setError('Accès non confirmé. Vérifiez votre adresse et la validation de ce navigateur.')
    } catch {
      setError('Connexion impossible. Vérifiez votre adresse et réessayez.')
    } finally {
      setBusy(false)
    }
  }
  if (mode === 'demo' || logged)
    return (
      <Workspace
        persistent={mode === 'local'}
        demo={mode === 'demo'}
        logout={() => signOut({ callbackUrl: '/' })}
      />
    )
  return (
    <main className="login">
      <div className="panel">
        <Logo />
        <h1>Connexion</h1>
        {mode === 'local' ? (
          <p>Recette locale · Données fictives conservées sur ce poste.</p>
        ) : (
          <p>Accédez au stock et aux dossiers de votre société.</p>
        )}
        {mode === 'off' ? (
          <p className="notice">
            Accès à configurer sur le serveur. Pour la recette locale, lancez <b>npm run local</b>.
          </p>
        ) : (
          <form
            className="accessForm"
            onSubmit={(e) => {
              e.preventDefault()
              void connect()
            }}
          >
            <label>
              Adresse e-mail
              <input
                required
                type="email"
                placeholder="prenom@entreprise.ma"
                maxLength={254}
                name="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  setCode('')
                  setError('')
                }}
                disabled={busy}
              />
            </label>
            <label>
              Code d’authentification (si activé)
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                maxLength={6}
                pattern="[0-9]{6}"
                name="totp"
                value={totp}
                onChange={(e) => {
                  setTotp(e.target.value.replace(/\D/g, ''))
                  setError('')
                }}
                disabled={busy}
              />
              <small>Second facteur TOTP : laissez vide s’il n’est pas activé pour votre compte.</small>
            </label>
            {code && (
              <section aria-live="polite" className="pairBox">
                <strong>Autoriser ce navigateur</strong>
                <p>
                  Transmettez ce code à votre administrateur par votre canal habituel. Il expire dans 10
                  minutes.
                </p>
                <code>{code}</code>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(code)
                      setCopied(true)
                    } catch {
                      setError('Sélectionnez le code pour le copier.')
                    }
                  }}
                >
                  <Copy />
                  {copied ? 'Code copié' : 'Copier le code'}
                </button>
              </section>
            )}
            <button className="btn primary w-full" disabled={busy}>
              {busy ? 'Vérification…' : code ? 'Continuer après validation' : 'Se connecter'}{' '}
              <ArrowRight />
            </button>
            {mode === 'device' && (
              <button
                type="button"
                className="accessLink"
                disabled={busy || !email.trim()}
                onClick={() => void connect(true)}
              >
                {code ? 'Actualiser le code' : 'Obtenir un code pour une autre société'}
              </button>
            )}
            {mode === 'local' && (
              <small>
                Premier essai · <b>orostocks.demo.admin@gmail.com</b>
              </small>
            )}
          </form>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <small className="flex items-center gap-2">
          <LockKeyhole size={15} /> Accès réservé aux comptes autorisés
        </small>
      </div>
    </main>
  )
}
