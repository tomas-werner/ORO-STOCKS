'use client'
import {
  Banknote,
  ChevronRight,
  Clock3,
  FileCheck2,
  FilePenLine,
  Landmark,
  AlarmClock,
  ReceiptText,
  HandCoins,
  History,
  Building2,
  Check,
} from 'lucide-react'
import { useApp, initials } from './context'
import { can, label, money, dateFR } from '../lib/shared'
import { stat, totals, type Row } from '../lib/model'
import { stockFlow, recoveryReport, cashForecast } from '../lib/reporting'
export const stepsFor = (days: number) => [
  { key: 'pending', title: 'En cours de signature', icon: FilePenLine, color: 'var(--text-secondary)', bg: 'var(--surface-muted)' },
  { key: 'waiting', title: 'Non reçus', icon: Clock3, color: 'var(--warning)', bg: 'var(--warning-soft)' },
  { key: 'received', title: 'Reçus / Expédiés', icon: FileCheck2, color: 'var(--success)', bg: 'var(--success-soft)' },
  { key: 'late', title: 'Retards > ' + days + ' j', icon: AlarmClock, color: 'var(--danger)', bg: 'var(--danger-soft)' },
]
const segments = [
  ['AVAILABLE', 'Disponibles', '#104c32'],
  ['reserved', 'Réservés', '#85b29b'],
  ['COMPROMIS', 'Compromis', '#c29e48'],
  ['SOLD', 'Vendus', '#746955'],
  ['CLOSED', 'Clôturés', '#222520'],
]
export function Financial({ short = false }: { short?: boolean }) {
  const { rows, go } = useApp()
  const amounts = totals(rows.finance.filter((r) => r.d?.status !== 'CANCELLED'))
  const boxes = [
    { title: 'Solde à recouvrer', value: amounts.balance, icon: HandCoins },
    { title: 'Fonds en séquestre', value: amounts.escrow, icon: Landmark },
    { title: 'Fonds encaissés', value: amounts.received, icon: Banknote },
    { title: 'TVA sur encaissements', value: amounts.vat, icon: ReceiptText },
  ]
  return (
    <div className={'moneygrid ' + (short ? 'short' : '')}>
      {boxes.slice(0, short ? 2 : 4).map(({ title, value, icon: Icon }) => (
        <button key={title} className="panel moneybox" onClick={() => go('finance')}>
          <div className="symbol">
            <Icon />
          </div>
          <div>
            <span>{title}</span>
            <b>{money(value)}</b>
          </div>
          {short && <ChevronRight size={18} />}
        </button>
      ))}
    </div>
  )
}
function Trend({ list, color, day }: { list: Row[]; color: string; day: string }) {
  const buckets = Array<number>(8).fill(0)
  for (const r of list) {
    const age = Math.floor((Date.parse(day) - Date.parse(r.a!.sent_at)) / 86400000)
    if (age >= 0 && age < 56) buckets[7 - Math.floor(age / 7)]++
  }
  const max = Math.max(1, ...buckets)
  return (
    <div
      className="minichart"
      role="img"
      aria-label="Envois par semaine, huit semaines"
      title={'Envois sur les 8 dernières semaines · ' + buckets.join(' / ')}
    >
      {buckets.map((n, i) => (
        <i
          key={i}
          style={{
            height: (n ? 20 + (n * 80) / max : 8) + '%',
            background: color,
            opacity: n ? 0.49 + (0.46 * i) / 7 : 0.16,
          }}
        />
      ))}
    </div>
  )
}
export function eventText(a: ReturnType<typeof useApp>['data']['audit'][number]) {
  const d = a.details
  if (a.action === 'IMPORT') return 'Import · ' + String(d.label) + ' · ' + String(d.count) + ' lot(s)'
  const action =
    a.action === 'EXPORT'
      ? 'Export'
      : a.action === 'PDF'
        ? 'Consultation PDF'
        : d.validated
          ? 'Validation'
          : a.action === 'INSERT'
            ? 'Ajout'
            : 'Mise à jour'
  return [
    action,
    d.act ? label(String(d.act)) : label(a.entity),
    d.label ? String(d.label) : d.status ? label(String(d.status)) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
export default function Home() {
  const { data, role, rows, go, open, project } = useApp()
  const late = rows.deals.filter((d) => d.late).sort((a, b) => b.age - a.age)
  const mortgage = rows.units.filter((r) => ['REQUESTED', 'MORTGAGED'].includes(r.u.mortgage_status))
  const count = (arr: Row[], k: string) => arr.filter((r) => stat(r.u) === k).length
  const n = rows.units.length
  let cursor = 0
  const parts = segments.map(([k, name, color]) => {
    const qty = count(rows.units, k),
      start = cursor,
      ratio = n ? qty / n : 0
    cursor += ratio
    return { k, name, color, start, qty, ratio }
  })
  return (
    <div className="dashboard">
      <div className="kpis">
        {stepsFor(data.settings.notary_reminder_days).map(({ key, title, icon: Icon, color, bg }) => {
          const list =
            key === 'late'
              ? late
              : rows.deals.filter((r) => r.state === key && r.d?.status !== 'CANCELLED')
          return (
            <button key={key} className="panel kpi" onClick={() => go('deals', key)}>
              <div className="khead">
                <div className="symbol" style={{ background: bg, color }}>
                  <Icon />
                </div>
                <span>{title}</span>
              </div>
              <div className="kbody">
                <strong>{list.length}</strong>
                <span>{list.length === 1 ? 'dossier' : 'dossiers'}</span>
                <Trend list={list} color={color} day={data.day} />
              </div>
            </button>
          )
        })}
      </div>
      <div className="twocol">
        <section className="panel stock">
          <div className="panelTop">
            <h2>Répartition du stock</h2>
            <button className="link" onClick={() => go('units')}>
              Voir le stock
            </button>
          </div>
          <div className="stockSummary">
            <div className="stock-ring">
              <svg viewBox="0 0 170 170" role="img" aria-label="Répartition par statut">
                <circle cx="85" cy="85" r="70" fill="none" style={{ stroke: 'var(--bg)' }} strokeWidth="19" />
                {parts.map((p) =>
                  p.qty ? (
                    <circle
                      key={p.k}
                      cx="85"
                      cy="85"
                      r="70"
                      fill="none"
                      stroke={p.color}
                      strokeWidth="19"
                      pathLength="100"
                      strokeDasharray={
                        Math.max(0.15, p.ratio * 100 - (p.ratio === 1 ? 0 : 0.65)) + ' 100'
                      }
                      strokeDashoffset={-100 * p.start}
                      transform="rotate(-90 85 85)"
                    >
                      <title>{p.name + ' · ' + p.qty}</title>
                    </circle>
                  ) : null,
                )}
              </svg>
              <div>
                <b>{n}</b>
                <small>lots au total</small>
              </div>
            </div>
            <div className="legend">
              {parts.map((p) => (
                <button key={p.k} onClick={() => go('units', p.k)}>
                  <i style={{ background: p.color }} />
                  <span>{p.name}</span>
                  <b>{p.qty}</b>
                  <small>
                    {(p.ratio * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %
                  </small>
                </button>
              ))}
            </div>
          </div>
          <div className="byProject">
            {data.projects
              .filter((p) => !project || project === p.id)
              .map((p) => {
                const list = rows.units.filter((r) => r.p.id === p.id)
                return (
                  <div key={p.id} title={parts.map((k) => k.name + ' ' + count(list, k.k)).join(' · ')}>
                    <span>{p.name}</span>
                    <div className="bar">
                      {parts.map((k) => (
                        <i key={k.k} style={{ flex: count(list, k.k), background: k.color }} />
                      ))}
                    </div>
                    <b>{list.length}</b>
                  </div>
                )
              })}
            {!data.projects.length && <p>Créez un projet dans les paramètres.</p>}
          </div>
        </section>
        <section className="panel attention">
          <div className="panelTop">
            <h2>
              Relances prioritaires <span className="counter">{late.length}</span>
            </h2>
            <button className="link" onClick={() => go('deals', 'late')}>
              Voir tout
            </button>
          </div>
          <div className="priority">
            {late.slice(0, 5).map((r, i) => (
              <button key={r.id} onClick={() => open('detail', r)}>
                <div className={'avatar a' + i}>{initials(r.client)}</div>
                <div className="flex-1 min-w-0">
                  <strong>{r.client}</strong>
                  <small>
                    {r.u.lot_code} · {r.notary}
                  </small>
                </div>
                <span className="badge late">
                  <Clock3 size={13} />
                  {r.age} j
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!late.length && (
              <p className="empty">
                <Check />
                Aucun dossier en retard.
              </p>
            )}
          </div>
        </section>
      </div>
      {can(role, 'DAF') && <Financial short />}
      {can(role, 'DAF', 'COMPTABLE') && (() => {
        const flow = stockFlow(data)
        const rec = recoveryReport(data)
        const fc = cashForecast(data, 6)
        return (
          <section className="panel attention">
            <div className="panelTop"><h2>Reporting écoulement, recouvrement, trésorerie</h2></div>
            <p className="notice">{fc.assumptions} Sans date : {fc.undated_cents ? money(fc.undated_cents / 100) : 'nd'}.</p>
            <div className="priority">
              {flow.map((f) => (
                <div key={f.project}><strong>{f.project}</strong><small> {f.total} lots · disponibles {f.available} · réservés {f.reserved} · compromis {f.compromis} · vendus {f.sold} · absorption {f.absorption_pct ?? 'nd'} %</small></div>
              ))}
              <div><strong>Recouvrement</strong><small> appelé {money(rec.called_cents / 100)} · encaissé {money(rec.collected_cents / 100)} · reste {money(rec.remaining_cents / 100)} · échu {money(rec.overdue_cents / 100)} · taux {rec.collection_pct ?? 'nd'} %</small></div>
              <div><strong>Trésorerie prévisionnelle</strong><small> {fc.months.map((m) => m.month + ' : ' + money(m.expected_cents / 100)).join(' · ')}</small></div>
            </div>
          </section>
        )
      })()}
      {data.alertCenter.length > 0 && (
        <section className="panel attention">
          <div className="panelTop">
            <h2>
              Centre d’alertes interne <span className="counter">{data.alertCenter.filter((a) => !a.acked).length}</span>
            </h2>
            <button className="link" onClick={() => go('settings', 'alerts')}>
              Toutes les alertes & journal
            </button>
          </div>
          <p className="notice">Appels de fonds, chèques impayés, options expirantes, relances notaire, TF en retard — aucun envoi externe.</p>
          <div className="priority">
            {data.alertCenter.filter((a) => !a.acked).slice(0, 5).map((a) => (
              <button key={a.id} onClick={() => go('settings', 'alerts')}>
                <div className="flex-1 min-w-0"><strong>{a.message}</strong></div>
                <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>{a.severity === 'danger' ? 'Urgent' : 'À vérifier'}</span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </section>
      )}
      {data.vefaAlerts.length > 0 && (
        <section className="panel attention">
          <div className="panelTop">
            <h2>
              Alertes VEFA <span className="counter">{data.vefaAlerts.length}</span>
            </h2>
            <button className="link" onClick={() => go('settings', 'vefa')}>
              Profils, permis & jalons
            </button>
          </div>
          <div className="priority">
            {data.vefaAlerts.slice(0, 5).map((a, i) => {
              const row = a.deal_id ? rows.deals.find((r) => r.id === a.deal_id) : undefined
              return (
                <button key={i} onClick={() => (row ? open('detail', row) : go('settings', 'vefa'))}>
                  <div className="flex-1 min-w-0">
                    <strong>{a.message}</strong>
                    <small>Alertes paramétrables, sans blocage. Paramètres sous la responsabilité de la société ; ne remplacent pas un notaire, un expert-comptable ni un conseil juridique.</small>
                  </div>
                  <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>
                    {a.severity === 'danger' ? 'Urgent' : 'À vérifier'}
                  </span>
                  <ChevronRight size={16} />
                </button>
              )
            })}
          </div>
        </section>
      )}

      {data.collectionSummary && can(role, 'DAF', 'COMPTABLE') && (
        <section className="panel attention">
          <div className="panelTop">
            <h2>
              Chèques & reste à recouvrer <span className="counter">{data.collectionAlerts.length}</span>
            </h2>
            <button className="link" onClick={() => go('settings', 'cheques')}>
              Portefeuille, remises & alertes
            </button>
          </div>
          <p className="notice">
            Reste à recouvrer {money(data.collectionSummary.remaining_cents / 100)} · couvert par chèques{' '}
            {money(data.collectionSummary.covered_cents / 100)} · reste net{' '}
            {money(data.collectionSummary.net_cents / 100)} · dont échu{' '}
            {money(data.collectionSummary.overdue_cents / 100)}. Portefeuille{' '}
            {money(data.collectionSummary.portfolio_cents / 100)} (
            {data.collectionSummary.portfolio_count}), échéances 30 j{' '}
            {money(data.collectionSummary.due_30d_cents / 100)}, remis{' '}
            {money(data.collectionSummary.remitted_cents / 100)}, impayés{' '}
            {money(data.collectionSummary.unpaid_cents / 100)}.
          </p>
          <div className="priority">
            {data.collectionAlerts.slice(0, 5).map((a, i) => {
              const row = a.deal_id ? rows.deals.find((r) => r.id === a.deal_id) : undefined
              return (
                <button key={i} onClick={() => (row ? open('detail', row) : go('settings', 'cheques'))}>
                  <div className="flex-1 min-w-0">
                    <strong>{a.message}</strong>
                    <small>
                      Chèque en portefeuille ≠ encaissé : seul le sort bancaire crée le paiement.
                    </small>
                  </div>
                  <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>
                    {a.severity === 'danger' ? 'Urgent' : 'À vérifier'}
                  </span>
                  <ChevronRight size={16} />
                </button>
              )
            })}
          </div>
        </section>
      )}

      {(data.titleAlerts.length > 0 ||
        data.portalRequests.some((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS')) &&
        can(role, 'DAF', 'JURIDIQUE') && (
          <section className="panel attention">
            <div className="panelTop">
              <h2>
                TF, mainlevées & portail acquéreur{' '}
                <span className="counter">
                  {data.titleAlerts.length +
                    data.portalRequests.filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS')
                      .length}
                </span>
              </h2>
              <button className="link" onClick={() => go('settings', 'titles')}>
                Suivi TF & alertes
              </button>
            </div>
            <div className="priority">
              {data.titleAlerts.slice(0, 4).map((a, i) => {
                const row = a.unit_id ? rows.units.find((r) => r.u.id === a.unit_id) : undefined
                return (
                  <button key={'t' + i} onClick={() => (row ? open('detail', row) : go('settings', 'titles'))}>
                    <div className="flex-1 min-w-0">
                      <strong>{a.message}</strong>
                      <small>Éclatement, TF individuel, quote-parts et mainlevées, lot par lot.</small>
                    </div>
                    <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>
                      {a.severity === 'danger' ? 'Urgent' : 'À vérifier'}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )
              })}
              {data.portalRequests
                .filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS')
                .slice(0, 4)
                .map((req) => {
                  const row = rows.deals.find((r) => r.d?.id === req.deal_id)
                  return (
                    <button key={req.id} onClick={() => (row ? open('detail', row) : go('settings', 'portal'))}>
                      <div className="flex-1 min-w-0">
                        <strong>
                          Demande portail · {req.subject}
                        </strong>
                        <small>
                          {row?.u.lot_code} · {row?.client} · {label(req.status)}
                        </small>
                      </div>
                      <span className="badge waiting">SAV</span>
                      <ChevronRight size={16} />
                    </button>
                  )
                })}
            </div>
          </section>
        )}
      <div className="twocol">
        <section className="panel">
          <div className="panelTop">
            <h2>
              Options & liste d’attente{' '}
              <span className="counter">{data.options.filter((o) => o.status === 'ACTIVE').length}</span>
            </h2>
            <button className="link" onClick={() => go('units', 'reserved')}>
              Voir les lots réservés
            </button>
          </div>
          {data.options
            .filter((o) => o.status === 'ACTIVE')
            .sort((a, b) => a.expires_at.localeCompare(b.expires_at))
            .slice(0, 4)
            .map((o) => {
              const row = rows.units.find((r) => r.u.id === o.unit_id)
              return (
                <button key={o.id} className="listline" onClick={() => row && open('detail', row)}>
                  <Building2 size={17} />
                  <div>
                    <strong>
                      {row?.u.lot_code} · {o.client_name}
                    </strong>
                    <small>Expiration automatique le {dateFR(o.expires_at)}</small>
                  </div>
                  <span className="badge reserved">Option</span>
                </button>
              )
            })}
          {!data.options.some((o) => o.status === 'ACTIVE') && (
            <p className="empty">Aucune option en cours.</p>
          )}
          <p className="notice">
            {data.waitlist.filter((w) => w.status === 'WAITING' || w.status === 'OFFERED').length}{' '}
            candidat(s) en liste d’attente ·{' '}
            {data.notifications.filter((n) => n.status === 'PREPARED').length} relance(s) notaire
            préparée(s), sans envoi externe.
          </p>
          {can(role, 'JURIDIQUE', 'DAF') && late.length > 0 && (
            <button className="btn" onClick={() => open('prepareNotaryReminders')}>
              Préparer les relances dues
            </button>
          )}
        </section>
        <section className="panel">
          <div className="panelTop">
            <h2>Mainlevées à suivre</h2>
            <button className="link" onClick={() => go('units', 'risk')}>
              Voir tout
            </button>
          </div>
          {mortgage.slice(0, 4).map((r) => (
            <button className="listline" key={r.id} onClick={() => open('detail', r)}>
              <Building2 size={17} />
              <div>
                <strong>{r.u.lot_code}</strong>
                <small>{r.p.name}</small>
              </div>
              <span className="badge waiting">{label(r.u.mortgage_status)}</span>
            </button>
          ))}
          {!mortgage.length && <p className="empty">Aucune mainlevée en attente.</p>}
        </section>
        {can(role, 'DAF') && (
          <section className="panel">
            <div className="panelTop">
              <h2>Activité de la société</h2>
              {role === 'ADMIN' && (
                <button className="link" onClick={() => go('settings', 'audit')}>
                  Journal d’audit
                </button>
              )}
            </div>
            {data.audit.slice(0, 4).map((a) => (
              <div key={a.id} className="listline">
                <History size={17} />
                <div>
                  <strong>{eventText(a)}</strong>
                  <small>
                    {a.actor || 'Initialisation'} · {dateFR(a.created_at)}
                  </small>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  )
}
