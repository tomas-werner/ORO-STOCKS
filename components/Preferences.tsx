'use client'
import { Pencil, Plus, Server } from 'lucide-react'
import { useApp } from './context'
import { dateFR, label } from '../lib/shared'
import { eventText } from './Home'
const names = {
  project: 'Projets',
  notary: 'Notaires',
  user: 'Utilisateurs',
  field: 'Colonnes personnalisées',
  audit: 'Journal d’audit',
  integrations: 'Connexions',
}
export default function Preferences() {
  const { filter, setFilter, data, open, preview } = useApp()
  const tab = (filter in names ? filter : 'project') as keyof typeof names
  const lists = {
    project: data.projects.map((p) => ({
      id: p.id,
      name: p.name,
      sub: p.city,
      status: 'TF mère · ' + p.tf_mere,
    })),
    notary: data.notaries.map((n) => ({
      id: n.id,
      name: n.name,
      sub: [n.email, n.phone].filter(Boolean).join(' · '),
      status: n.city,
    })),
    user: data.team.map((u) => ({
      id: u.id,
      name: u.name,
      sub: u.email,
      status: label(u.role) + (u.is_active ? ' · Actif' : ' · Inactif'),
    })),
    field: data.fields.map((f) => ({
      id: f.id,
      name: f.label,
      sub: label(f.entity_type) + ' · ' + label(f.field_type) + ' · Ordre ' + f.sort_order,
      status: f.is_archived ? 'Archivée' : 'Active',
    })),
  }
  return (
    <>
      <div className="chips">
        {Object.entries(names).map(([k, v]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setFilter(k)}>
            {v}
          </button>
        ))}
      </div>
      <div className="panel preferences">
        <div className="panelTop">
          <h2>{names[tab]}</h2>
          {tab !== 'audit' && tab !== 'integrations' && !preview && (
            <button className="btn primary" onClick={() => open(tab)}>
              <Plus />
              Ajouter
            </button>
          )}
        </div>
        {tab === 'audit' ? (
          <>
            <p>{data.audit.length} derniers événements de la société, en lecture seule.</p>
            {data.audit.map((a) => (
              <details key={a.id}>
                <summary>
                  <span>{eventText(a)}</span>
                  <small>
                    {a.actor || 'Système'} ·{' '}
                    {new Date(a.created_at).toLocaleString('fr-FR', { timeZone: 'Africa/Casablanca' })}
                  </small>
                </summary>
                <p>Identifiant · {a.record_id || a.id}</p>
                <p>
                  {Array.isArray(a.details.fields)
                    ? 'Champs concernés · ' + a.details.fields.join(', ')
                    : a.action}
                </p>
              </details>
            ))}
          </>
        ) : tab === 'integrations' ? (
          <>
            <p>
              Les identifiants sont gérés dans les variables d’environnement du serveur. Aucun secret
              n’est affiché ici.
            </p>
            {Object.entries(data.integrations || {}).map(([k, v]) => (
              <div className="listline" key={k}>
                <Server />
                <strong>
                  {
                    { postgres: 'PostgreSQL / Neon', cloudinary: 'Cloudinary', google: 'Google OAuth' }[
                      k
                    ]
                  }
                </strong>
                <span className={'badge ' + (preview ? '' : v ? 'received' : 'waiting')}>
                  {preview
                    ? 'Aperçu'
                    : v
                      ? k === 'postgres'
                        ? 'Base connectée'
                        : 'Variables présentes'
                      : 'À configurer'}
                </span>
              </div>
            ))}
          </>
        ) : (
          <>
            {lists[tab].map((r) => (
              <div className="listline" key={r.id}>
                <div>
                  <strong>{r.name}</strong>
                  <small>{r.sub}</small>
                </div>
                <span className="badge">{r.status}</span>
                {!preview && (
                  <button
                    className="iconbtn"
                    aria-label={'Modifier ' + r.name}
                    onClick={() => open(tab, undefined, r.id)}
                  >
                    <Pencil />
                  </button>
                )}
              </div>
            ))}
            {!lists[tab].length && <p className="empty">Aucun élément enregistré.</p>}
            {tab === 'field' && (
              <small className="notice">
                L’archivage masque la colonne et conserve les valeurs historiques. Les colonnes métier
                restent protégées.
              </small>
            )}
          </>
        )}
      </div>
    </>
  )
}
