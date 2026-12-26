'use client'
import { useState, useEffect, useMemo, useRef } from 'react'
import dynamic from 'next/dynamic'
import {
  LayoutDashboard,
  Building2,
  FolderOpen,
  ShieldCheck,
  Wallet,
  Settings,
  Plus,
  Bell,
  Menu,
  ChevronDown,
  LogOut,
  RefreshCw,
  X,
  ChevronRight,
  PanelsTopLeft,
  Upload,
  CalendarDays,
  Check,
  Info,
  Layers3,
  Search,
  Moon,
  Sun,
} from 'lucide-react'
import type { Data } from '../lib/server/read'
import { dataRows, type Page, type Grid, type Row } from '../lib/model'
import { can, label, roles } from '../lib/shared'
import { Context, Logo, headings, type Dialog, initials, downloadBlob } from './context'
import { useMediaQuery } from './use-media-query'
import Home from './Home'
import TableView from './TableView'
const Preferences = dynamic(() => import('./Preferences'))
const Dialogs = dynamic(() => import('./Dialogs'))
const CommandPalette = dynamic(() => import('./CommandPalette'))
import { HelpButton, OnboardingPanel } from './Autonomy'
import { isLocale, localeDir, tShell, type Locale } from '../lib/i18n'
const icons = {
  home: LayoutDashboard,
  units: Building2,
  deals: FolderOpen,
  vault: ShieldCheck,
  finance: Wallet,
  settings: Settings,
}
const tabs: Page[] = ['home', 'units', 'deals', 'vault', 'finance', 'settings']
function allowed(role: string) {
  return tabs.filter(
    (k) =>
      k === 'units' ||
      (k === 'home' && can(role, 'DAF', 'JURIDIQUE')) ||
      (k === 'deals' && can(role, 'DAF', 'JURIDIQUE')) ||
      (k === 'vault' && can(role, 'DAF', 'JURIDIQUE')) ||
      (k === 'finance' && can(role, 'COMPTABLE', 'DAF')) ||
      (k === 'settings' && role === 'ADMIN'),
  )
}
export default function Workspace({
  initial,
  demo = false,
  persistent = false,
  logout,
}: {
  initial?: Data
  demo?: boolean
  persistent?: boolean
  logout?: () => void
}) {
  const [data, setData] = useState<Data | undefined>(initial),
    preview = !!initial
  const [tenant, setTenant] = useState(''),
    [demoRole, setDemoRole] = useState('ADMIN')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [toast, setToast] = useState<{ message: string; bad: boolean } | null>(null)
  const [current, setCurrent] = useState<Page>('home'),
    [project, setProject] = useState(''),
    [filter, setFilter] = useState('all')
  const [updated, setUpdated] = useState('')
  const [dialog, setDialog] = useState<Dialog | null>(null),
    [menu, setMenu] = useState(false),
    [palette, setPalette] = useState(false),
    [theme, setTheme] = useState<'light' | 'dark'>('light'),
    [locale, setLocaleState] = useState<Locale>('fr')
  const [columns, setColumns] = useState<Record<string, string[]>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    seq = useRef(0),
    working = useRef(false)
  const mobile = useMediaQuery('(max-width: 930px)')
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
    const savedLocale = localStorage.getItem('oro-locale')
    if (isLocale(savedLocale)) setLocaleState(savedLocale)
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = localeDir(locale)
    try { localStorage.setItem('oro-locale', locale) } catch {}
  }, [locale])
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('oro-theme', next)
    } catch {}
  }
  const rows = useMemo(() => {
    if (!data) return
    const all = dataRows(data)
    if (project)
      for (const k of Object.keys(all) as Grid[]) all[k] = all[k].filter((r) => r.p.id === project)
    return all
  }, [project, data])
  function notify(message: string, bad = false) {
    setToast({ message, bad })
    if (timer.current) clearTimeout(timer.current)
    if (!bad) timer.current = setTimeout(() => setToast(null), 5500)
  }
  // Idempotence côté client (correctif audit 1.14.0) : pour les actions
  // idempotentes, une clé stable par contenu exact est envoyée en en-tête
  // Idempotency-Key ; une relance (double clic, réponse perdue, resoumission
  // du même formulaire) rejoue le résultat serveur sans doublon.
  const idempotencyKeys = useRef(new Map<string, string>())
  const IDEMPOTENT_ACTIONS = new Set([
    'savCreate',
    'settlementCreate',
    'eoiCreate',
    'generateSchedule',
    'issueFundCall',
  ])
  function idempotencyKey(path: string, body?: unknown) {
    if (body instanceof FormData) {
      const provided = body.get('idempotency_key')
      return typeof provided === 'string' && provided ? provided : undefined
    }
    if (path !== 'actions' || !body || typeof body !== 'object') return undefined
    const action = (body as { action?: string }).action
    if (!action || !IDEMPOTENT_ACTIONS.has(action)) return undefined
    const fingerprint = JSON.stringify(body)
    let key = idempotencyKeys.current.get(fingerprint)
    if (!key) {
      key = crypto.randomUUID()
      idempotencyKeys.current.set(fingerprint, key)
    }
    return key
  }
  async function send(path: string, body?: unknown) {
    if (preview) throw Error('Visite en lecture seule')
    const form = body instanceof FormData
    const idem = idempotencyKey(path, body)
    const resp = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: {
        'X-Requested-With': 'ORO STOCKS',
        ...(!form ? { 'Content-Type': 'application/json' } : {}),
        ...(tenant ? { 'X-Tenant': tenant } : {}),
        ...(demo ? { 'X-Demo-Role': demoRole } : {}),
        ...(idem ? { 'Idempotency-Key': idem } : {}),
      },
      body: form ? body : JSON.stringify(body),
    })
    if (!resp.ok) {
      const e = await resp.json().catch(() => ({}))
      if (resp.status === 401) {
        setData(undefined)
        setError('Session expirée')
      }
      throw Error(e.error || 'Opération impossible')
    }
    return resp
  }
  async function refresh() {
    if (preview) return
    const request = ++seq.current
    try {
      const response = await send('data'),
        fresh: Data = await response.json()
      if (request === seq.current) {
        setError('')
        setUpdated(new Date().toLocaleTimeString('fr-FR', { timeZone: 'Africa/Casablanca' }))
        setData(fresh)
        setTenant(fresh.user.tenant_id)
      }
    } catch (e) {
      if (request === seq.current) {
        setData(undefined)
        setError((e as Error).message)
        setDialog(null)
      }
    }
  }
  useEffect(() => {
    if (preview) return
    refresh()
    const t = setInterval(() => {
      if (!document.hidden && !working.current) refresh()
    }, 20000)
    const focus = () => {
      if (!working.current) refresh()
    }
    const visible = () => {
      if (!document.hidden) focus()
    }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('online', focus)
    window.addEventListener('focus', focus)
    return () => {
      clearInterval(t)
      seq.current++
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('online', focus)
      window.removeEventListener('focus', focus)
    }
  }, [tenant, demoRole, preview])
  useEffect(() => {
    if (preview || !tenant) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>, debounce: ReturnType<typeof setTimeout>
    async function subscribe() {
      try {
        const response = await fetch('/api/events', {
          headers: { 'X-Tenant': tenant, ...(demo ? { 'X-Demo-Role': demoRole } : {}) },
          signal: controller.signal,
          cache: 'no-store',
        })
        if (response.status === 204 || response.status === 403 || response.status === 401) return
        if (!response.ok || !response.body) throw Error()
        const reader = response.body.getReader(),
          decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const messages = buffer.split('\n\n')
          buffer = messages.pop() || ''
          if (messages.includes('data: changed')) {
            clearTimeout(debounce)
            debounce = setTimeout(() => {
              if (!document.hidden && !working.current) refresh()
            }, 180)
          }
        }
      } catch {}
      if (!controller.signal.aborted) timer = setTimeout(subscribe, 2500)
    }
    subscribe()
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(debounce)
    }
  }, [preview, tenant, demoRole])
  async function run(fn: () => Promise<unknown>, message = 'Enregistrement effectué') {
    if (working.current) return
    working.current = true
    setBusy(true)
    try {
      await fn()
      setDialog(null)
      await refresh()
      notify(message)
    } catch (e) {
      notify((e as Error).message, true)
    } finally {
      setBusy(false)
      working.current = false
    }
  }
  async function pdf(id: string, download = false) {
    const win = download ? null : window.open('about:blank', '_blank')
    try {
      const { url } = await (await send('documents/link', { id, download })).json()
      const res = await fetch(url, {
        headers: demo ? { 'X-Demo-Role': demoRole } : {},
        cache: 'no-store',
      })
      if (!res.ok) throw Error((await res.json()).error || 'PDF indisponible')
      const blob = await res.blob()
      if (win) {
        const href = URL.createObjectURL(blob)
        win.opener = null
        win.location.replace(href)
        setTimeout(() => URL.revokeObjectURL(href), 120000)
      } else downloadBlob(blob, 'Acte-' + id + '.pdf')
    } catch (e) {
      win?.close()
      notify((e as Error).message, true)
    }
  }
  if (!data || !rows)
    return (
      <div className="login">
        <section className="panel">
          <Logo />
          <p>{error || 'Chargement de votre espace…'}</p>
          {error && (
            <div className="actions">
              <button
                className="btn"
                onClick={() => {
                  setTenant('')
                  refresh()
                }}
              >
                Réessayer
              </button>
              {logout && !demo && (
                <button className="btn primary" onClick={logout}>
                  Se déconnecter
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    )
  const role = data.user.role,
    nav = allowed(role),
    page = nav.includes(current) ? current : nav[0]
  const late = rows.deals.filter((r) => r.late).length
  const go = (next: Page, f = 'all') => {
    setFilter(f)
    setCurrent(next)
    setMenu(false)
    setDialog(null)
    window.scrollTo(0, 0)
  }
  const open = (kind: string, row?: Row, id?: string, entity?: string) => {
    setToast(null)
    setDialog({ kind, row, id, entity })
    setMenu(false)
  }
  const close = () => !working.current && setDialog(null)
  const hidden = columns[page] || []
  function reset() {
    setDialog(null)
    setColumns({})
    setProject('')
    go('home')
    setData(undefined)
    setTenant('')
  }
  const primary =
    page === 'units' && can(role, 'JURIDIQUE')
      ? ['unit', 'Ajouter un lot']
      : page === 'finance' && can(role, 'COMPTABLE')
        ? ['payment', 'Saisir un paiement']
        : (page === 'home' || page === 'deals' || role === 'COMMERCIAL') &&
            can(role, 'JURIDIQUE', 'COMMERCIAL')
          ? ['deal', 'Nouveau dossier']
          : null
  return (
    <Context.Provider
      value={{
        failure: toast?.bad ? toast.message : undefined,
        data,
        role,
        rows,
        page,
        project,
        preview,
        busy,
        go,
        open,
        close,
        run,
        send,
        save: (payload, msg) => run(() => send('actions', payload), msg),
        notify,
        pdf,
        filter,
        setFilter,
        locale,
        setLocale: setLocaleState,
        hidden,
        setHidden: (v) => setColumns({ ...columns, [page]: v }),
      }}
    >
      <a className="skipLink" href="#oro-content">{tShell(locale, 'skip')}</a>
      <div className="shell">
        {menu && mobile && (
          <button className="veil" aria-label="Fermer le menu" onClick={() => setMenu(false)} />
        )}
        <aside className={menu ? 'sidebar expanded' : 'sidebar'}>
          <Logo />
          <div className="company">
            <span className="companyIcon">
              <Building2 size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <small>Société</small>
              <strong>{data.orgs.find((o) => o.id === data.user.tenant_id)?.name}</strong>
            </div>
            {data.orgs.length > 1 && (
              <>
                <ChevronDown size={16} />
                <select
                  aria-label="Changer de société"
                  value={data.user.tenant_id}
                  onChange={(e) => {
                    reset()
                    setTenant(e.target.value)
                  }}
                >
                  {data.orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          <div className="navLabel">Menu principal</div>
          <nav aria-label={tShell(locale, 'navigation')}>
            {nav.map((k) => {
              const Icon = icons[k]
              return (
                <button key={k} className={k === page ? 'active' : ''} aria-current={k === page ? 'page' : undefined} onClick={() => go(k)}>
                  <Icon />
                  <span>{tShell(locale, k)}</span>
                  {k === 'deals' && late > 0 && <b className="counter">{late}</b>}
                </button>
              )
            })}
          </nav>
          <div className="sidefoot">
            {(preview || demo || persistent) && (
              <div className="previewInfo">
                <span>
                  <Info size={16} />
                  {preview ? 'Présentation' : persistent ? 'Recette locale' : 'Démo locale'}
                </span>
                <small>
                  {preview
                    ? 'Lecture seule · Données fictives'
                    : persistent
                      ? 'Données fictives conservées'
                      : 'Base temporaire · Rôle simulé'}
                </small>
                {demo && (
                  <select
                    aria-label="Rôle de démonstration"
                    value={demoRole}
                    onChange={(e) => {
                      reset()
                      setDemoRole(e.target.value)
                    }}
                  >
                    {roles.map((r) => (
                      <option key={r} value={r}>
                        {label(r)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            {!preview && updated && <small className="syncTime">Actualisé à {updated}</small>}
            <div className="profile">
              <span className="avatar">{initials(data.user.name)}</span>
              <div className="flex-1 min-w-0">
                <strong>{data.user.name}</strong>
                <small>{label(role)}</small>
              </div>
              {!preview && !demo && (
                <button className="iconbtn" aria-label={tShell(locale, 'logout')} onClick={logout}>
                  <LogOut />
                </button>
              )}
            </div>
          </div>
        </aside>
        <div className="main">
          <header>
            <div className="crumb">
              {mobile ? (
                <button className="iconbtn" aria-label="Navigation" onClick={() => setMenu(true)}>
                  <Menu />
                </button>
              ) : (
                <>
                  <PanelsTopLeft size={18} />
                  <span>Espace de travail</span>
                  <ChevronRight size={14} />
                </>
              )}
              {mobile ? <Logo /> : <b>{tShell(locale, page)}</b>}
            </div>
            <div className="actions">
              <span className="topDate">
                <CalendarDays size={16} />
                {new Intl.DateTimeFormat('fr-FR', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(new Date(data.day))}
              </span>
              <button
                className="searchBtn"
                aria-label={tShell(locale, 'search') + ' (Ctrl+K)'}
                aria-keyshortcuts="Control+K Meta+K"
                onClick={() => setPalette(true)}
              >
                <Search size={16} />
                <span>{tShell(locale, 'search')}</span>
                <kbd>Ctrl K</kbd>
              </button>
              <select aria-label={tShell(locale, 'language')} value={locale} onChange={(e) => setLocaleState(e.target.value as Locale)}>
                <option value="fr">FR</option><option value="en">EN</option><option value="ar">AR</option>
              </select>
              <button
                className="iconbtn"
                aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
                title={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
                aria-pressed={theme === 'dark'}
                onClick={toggleTheme}
              >
                {theme === 'dark' ? <Sun /> : <Moon />}
              </button>
              <HelpButton space={page} />
              {!preview && (
                <button
                  className="iconbtn"
                  aria-label={tShell(locale, 'refresh')}
                  title={tShell(locale, 'refresh')}
                  onClick={() => refresh()}
                >
                  <RefreshCw />
                </button>
              )}
              {nav.includes('deals') && (
                <button
                  className="iconbtn bell"
                  aria-label={'Dossiers en retard, ' + late}
                  onClick={() => go('deals', 'late')}
                >
                  <Bell />
                  {late > 0 && <i />}
                </button>
              )}
              {mobile && <span className="avatar">{initials(data.user.name)}</span>}
            </div>
          </header>
          <main className="content" id="oro-content" tabIndex={-1}>
            {mobile && (preview || demo || persistent) && (
              <p className="mobileTag">
                {preview
                  ? 'Présentation · Données fictives en lecture seule'
                  : persistent
                    ? 'Recette locale · Données conservées'
                    : 'Démo locale · Données temporaires'}
              </p>
            )}
            <div className="pageHead">
              <div>
                <h1>{tShell(locale, page)}</h1>
                <p>
                  {
                    {
                      home: 'Suivi des dossiers notariés et du stock immobilier',
                      units: 'Inventaire des biens et suivi des mainlevées',
                      deals: 'Suivi des envois, signatures et retours du notaire',
                      vault: 'Pièces des dossiers et contrôle d’intégrité',
                      finance: 'Encaissements, chèques en portefeuille, remises et reste à recouvrer',
                      settings: 'Organisation, accès et personnalisation de votre espace',
                    }[page]
                  }
                </p>
              </div>
              <div className="actions">
                {page !== 'settings' && (
                  <label className="project">
                    <Layers3 size={17} />
                    <select
                      aria-label="Projet"
                      value={project}
                      onChange={(e) => setProject(e.target.value)}
                    >
                      <option value="">Tous les projets</option>
                      {data.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {page === 'finance' && !preview && can(role, 'DAF', 'COMPTABLE') && (
                  <button className="btn" onClick={() => open('bankRemittance')}>
                    Remise en banque
                  </button>
                )}
                {page === 'units' && !preview && can(role, 'JURIDIQUE') && (
                  <button className="btn" onClick={() => open('import')}>
                    <Upload />
                    Importer
                  </button>
                )}
                {primary && !preview && (
                  <button className="btn primary" onClick={() => open(primary[0])}>
                    <Plus />
                    {primary[1]}
                  </button>
                )}
                {preview && page === 'home' && (
                  <button className="btn primary" onClick={() => go('deals')}>
                    <FolderOpen />
                    Voir les dossiers
                  </button>
                )}
              </div>
            </div>
            {page === 'home' && <OnboardingPanel />}
            {page === 'home' ? (
              <Home />
            ) : page === 'settings' ? (
              <Preferences />
            ) : (
              <TableView key={page + project} grid={page} />
            )}
          </main>
        </div>
      </div>
      {dialog && <Dialogs key={dialog.kind + dialog.id} dialog={dialog} />}
      {palette && (
        <CommandPalette pages={nav} onClose={() => setPalette(false)} onProject={setProject} />
      )}
      {toast && (
        <button
          className={'toast ' + (toast.bad ? 'bad' : '')}
          role={toast.bad ? 'alert' : 'status'}
          onClick={() => setToast(null)}
        >
          {toast.bad ? <Info /> : <Check />}
          {toast.message}
          <X size={15} />
        </button>
      )}
    </Context.Provider>
  )
}
