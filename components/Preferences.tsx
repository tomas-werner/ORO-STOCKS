'use client'
import { Pencil, Plus, Server, MonitorCheck } from 'lucide-react'
import { useApp } from './context'
import { dateFR, label } from '../lib/shared'
import { eventText } from './Home'
const names = {
  project: 'Projets',
  notary: 'Notaires',
  user: 'Utilisateurs',
  field: 'Colonnes personnalisées',
  audit: 'Journal d’audit',
  rules: 'Règles de vente',
  notifications: 'Relances préparées',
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
      status: (p.archived_at ? 'Archivé · ' : '') + 'TF mère · ' + p.tf_mere,
      archived: !!p.archived_at,
    })),
    notary: data.notaries.map((n) => ({
      id: n.id,
      name: n.name,
      sub: [n.email, n.phone].filter(Boolean).join(' · '),
      status: (n.archived_at ? 'Archivé · ' : '') + n.city,
      archived: !!n.archived_at,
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
          {tab === 'rules' && !preview && (
            <button className="btn primary" onClick={() => open('businessSettings')}>
              <Pencil />
              Modifier les règles
            </button>
          )}
          {tab === 'notifications' && !preview && (
            <button className="btn primary" onClick={() => open('prepareNotaryReminders')}>
              <Plus />
              Préparer les relances dues
            </button>
          )}
          {tab !== 'audit' &&
            tab !== 'integrations' &&
            tab !== 'rules' &&
            tab !== 'notifications' &&
            !preview && (
              <button className="btn primary" onClick={() => open(tab)}>
                <Plus />
                Ajouter
              </button>
            )}
        </div>
        {tab === 'user' ? (
          <>
            <p>
              {preview
                ? 'Ces comptes fictifs illustrent les cinq rôles. La liste réelle est réservée aux administrateurs de la société.'
                : 'Liste privée des adresses autorisées. Seuls les administrateurs de cette société peuvent la consulter et la modifier.'}
            </p>
            <div className="accessTable">
              <table>
                <thead>
                  <tr>
                    <th>Utilisateur</th>
                    <th>Rôle</th>
                    <th>Accès</th>
                    <th>Dernière connexion</th>
                    {!preview && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.team.map((u) => {
                    const active = data.devices.filter((d) => d.user_id === u.id)
                    return (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.name}</strong>
                          <small>{u.email}</small>
                          {active.map((d) => (
                            <div key={d.id} className="accessDevice">
                              <span>
                                {d.label} · jusqu’au {dateFR(d.expires_at.slice(0, 10))}
                              </span>
                              {!preview && (
                                <button
                                  className="accessLink"
                                  onClick={() => open('revokeDevice', undefined, d.id)}
                                >
                                  Révoquer
                                </button>
                              )}
                            </div>
                          ))}
                        </td>
                        <td>{label(u.role)}</td>
                        <td>
                          <span className={'badge ' + (u.is_active ? 'received' : 'waiting')}>
                            {u.is_active ? 'Actif' : 'Inactif'}
                          </span>
                        </td>
                        <td>
                          {u.last_login_at
                            ? new Date(u.last_login_at).toLocaleString('fr-FR', {
                                timeZone: 'Africa/Casablanca',
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : 'Jamais'}
                        </td>
                        {!preview && (
                          <td>
                            <div className="flex items-center gap-2">
                              <button
                                className="iconbtn"
                                aria-label={'Modifier ' + u.name}
                                onClick={() => open('user', undefined, u.id)}
                              >
                                <Pencil />
                              </button>
                              {data.accessMode === 'device' && u.is_active && (
                                <button
                                  className="btn"
                                  onClick={() => open('approveDevice', undefined, u.id)}
                                >
                                  <MonitorCheck />
                                  Autoriser
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : tab === 'rules' ? (
          <>
            <p>
              Durées et modèle de relance propres à votre société. Ce sont vos règles commerciales :
              ajustez-les selon vos pratiques et vos engagements, elles ne remplacent pas les délais
              convenus avec les acquéreurs et les études notariales.
            </p>
            {[
              ['Durée d’option par défaut', data.settings.option_days + ' jours'],
              ['Durée d’option maximale', data.settings.option_max_days + ' jours'],
              ['Fenêtre de proposition (liste d’attente)', data.settings.waitlist_offer_days + ' jours'],
              ['Seuil de relance notaire', data.settings.notary_reminder_days + ' jours'],
              ['Objet du modèle de relance', data.settings.notary_reminder_subject],
            ].map(([k, v]) => (
              <div className="listline" key={k}>
                <strong>{k}</strong>
                <span>{v}</span>
              </div>
            ))}
            <details>
              <summary>Modèle de relance notaire</summary>
              <p style={{ whiteSpace: 'pre-wrap' }}>{data.settings.notary_reminder_template}</p>
              <small>
                Variables : {'{notaire}, {lot}, {projet}, {acte}, {acquereur}, {envoi}, {jours}'}
              </small>
            </details>
          </>
        ) : tab === 'notifications' ? (
          <>
            <p>
              Journal des relances notaire préparées. Aucun envoi externe n’est effectué à ce stade :
              relisez chaque texte, puis envoyez-le par vos moyens habituels et tracez la relance dans le
              dossier.
            </p>
            {data.notifications.map((n) => (
              <details key={n.id}>
                <summary>
                  <span>
                    {n.subject} · {label(n.status)}
                  </span>
                  <small>
                    {n.recipient_name} · {n.recipient_email || 'e-mail manquant'} ·{' '}
                    {dateFR(n.prepared_at)}
                  </small>
                </summary>
                <p style={{ whiteSpace: 'pre-wrap' }}>{n.body}</p>
                {n.discard_reason && <small>Motif d’abandon : {n.discard_reason}</small>}
                {!preview && n.status === 'PREPARED' && (
                  <div className="actions">
                    <button className="btn" onClick={() => open('discardNotification', undefined, n.id)}>
                      Abandonner
                    </button>
                  </div>
                )}
              </details>
            ))}
            {!data.notifications.length && <p className="empty">Aucune relance préparée.</p>}
          </>
        ) : tab === 'audit' ? (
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
                {a.action === 'IMPORT' && (
                  <>
                    <p>
                      {String(a.details.area)} m² · {String(a.details.total)} DH
                    </p>
                    <p>
                      SHA-256 ·{' '}
                      <code style={{ overflowWrap: 'anywhere' }}>{String(a.details.sha256)}</code>
                    </p>
                  </>
                )}
                <p>
                  {Array.isArray(a.details.fields)
                    ? 'Champs concernés · ' + a.details.fields.join(', ')
                    : a.action}
                </p>
              </details>
            ))}
          </>
        ) : tab === 'integrations' && preview ? (
          <>
            <p>
              Cette présentation fonctionne hors ligne avec des données fictives. Sur le site partagé,
              chaque collaborateur ouvre le même lien et utilise son adresse sur un navigateur approuvé.
            </p>
            <div className="listline">
              <MonitorCheck />
              <strong>Accès par rôle</strong>
              <span>Appareil validé par un administrateur</span>
            </div>
            <div className="listline">
              <Server />
              <strong>Stock partagé</strong>
              <span>Actualisation après enregistrement</span>
            </div>
            <div className="listline">
              <Server />
              <strong>Documents</strong>
              <span>Pièces privées accessibles sur autorisation</span>
            </div>
          </>
        ) : tab === 'integrations' ? (
          <>
            <p>
              Les identifiants sont gérés dans les variables d’environnement du serveur. Aucun secret
              n’est affiché ici.
            </p>
            <div className="listline">
              <Server />
              <strong>Connexion</strong>
              <span className="badge received">
                {
                  {
                    device: 'Appareil validé',
                    local: 'Adresse locale',
                    demo: 'Profils simulés',
                    off: 'À configurer',
                  }[data.accessMode]
                }
              </span>
            </div>
            {Object.entries(data.integrations || {}).map(([k, v]) => (
              <div className="listline" key={k}>
                <Server />
                <strong>
                  {
                    {
                      postgres: 'PostgreSQL / Neon',
                      cloudinary: 'Cloudinary',
                      notifications: 'Fournisseur d’envoi (relances)',
                    }[k]
                  }
                </strong>
                <span className={'badge ' + (preview ? '' : v ? 'received' : 'waiting')}>
                  {preview
                    ? 'Aperçu'
                    : v
                      ? k === 'postgres'
                        ? 'Base connectée'
                        : k === 'notifications'
                          ? 'Déclaré — envoi non intégré'
                          : 'Variables présentes'
                      : k === 'notifications'
                        ? 'Non configuré — préparation seule'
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
                  <>
                    <button
                      className="iconbtn"
                      aria-label={'Modifier ' + r.name}
                      onClick={() => open(tab, undefined, r.id)}
                    >
                      <Pencil />
                    </button>
                    {(tab === 'project' || tab === 'notary') && (
                      <button className="btn" onClick={() => open('archive', undefined, r.id, tab)}>
                        {'archived' in r && r.archived ? 'Restaurer' : 'Archiver'}
                      </button>
                    )}
                  </>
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
