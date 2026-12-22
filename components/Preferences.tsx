'use client'
import { Pencil, Plus, Server, MonitorCheck } from 'lucide-react'
import { useApp } from './context'
import { can, dateFR, label, money } from '../lib/shared'
import { VEFA_NOTICE } from '../lib/vefa'
import { COLLECTION_NOTICE, chequeStatusLabel } from '../lib/cheques'
import { eventText } from './Home'
const names = {
  project: 'Projets',
  notary: 'Notaires',
  user: 'Utilisateurs',
  field: 'Colonnes personnalisées',
  audit: 'Journal d’audit',
  rules: 'Règles de vente',
  vefa: 'VEFA & jalons',
  notifications: 'Relances préparées',
  cheques: 'Chèques & recouvrement',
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
          {tab === 'vefa' && !preview && can(data.user.role, 'DAF', 'JURIDIQUE') && (
            <button className="btn primary" onClick={() => open('vefaProfile')}>
              <Plus />
              Nouveau profil VEFA
            </button>
          )}
          {tab === 'cheques' && !preview && can(data.user.role, 'DAF', 'COMPTABLE') && (
            <button className="btn primary" onClick={() => open('bankRemittance')}>
              <Plus />
              Nouvelle remise en banque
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
            tab !== 'vefa' &&
            tab !== 'cheques' &&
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
        ) : tab === 'vefa' ? (
          <>
            <p>{VEFA_NOTICE}</p>
            {data.vefaAlerts.length > 0 && (
              <section>
                <h3>Alertes VEFA ({data.vefaAlerts.length})</h3>
                {data.vefaAlerts.slice(0, 20).map((a, i) => (
                  <p className="notice" key={i}>
                    <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>
                      {a.severity === 'danger' ? 'Urgent' : 'À vérifier'}
                    </span>{' '}
                    {a.message}
                  </p>
                ))}
              </section>
            )}
            <section>
              <h3>Profils d’échéancier</h3>
              {data.vefaProfiles.map((profile) => (
                <details key={profile.id} open={profile.status === 'ACTIVE'}>
                  <summary>
                    <span>
                      {profile.name} ·{' '}
                      {profile.project_id
                        ? data.projects.find((p) => p.id === profile.project_id)?.name
                        : 'Société'}{' '}
                      · {label(profile.status === 'ACTIVE' ? 'ACTIVE' : profile.status)}
                    </span>
                    <small>
                      Prénotation dès {Number(profile.prenotation_threshold_pct).toLocaleString('fr-FR')}{' '}
                      % payé · appels à {profile.fund_call_due_days} j · alertes permis{' '}
                      {profile.permit_alert_days} j / garantie {profile.guarantee_alert_days} j
                    </small>
                  </summary>
                  {data.vefaProfileLines
                    .filter((l) => l.profile_id === profile.id)
                    .map((l) => (
                      <div className="listline" key={l.id}>
                        <div>
                          <strong>
                            {l.sort_order}. {l.label}
                          </strong>
                          <small>
                            {label(l.trigger_type)} · clé {l.milestone_key}
                          </small>
                        </div>
                        <span className="badge">{Number(l.percent).toLocaleString('fr-FR')} %</span>
                      </div>
                    ))}
                  {profile.notes && <small>{profile.notes}</small>}
                  {!preview &&
                    profile.status !== 'ARCHIVED' &&
                    can(data.user.role, 'DAF', 'JURIDIQUE') && (
                      <div className="actions">
                        <button
                          className="btn"
                          onClick={() => open('vefaProfile', undefined, profile.id)}
                        >
                          <Pencil /> Modifier
                        </button>
                        <button
                          className="btn danger"
                          onClick={() => open('archiveVefaProfile', undefined, profile.id)}
                        >
                          Archiver
                        </button>
                      </div>
                    )}
                </details>
              ))}
              {!data.vefaProfiles.length && (
                <p className="empty">
                  Aucun profil VEFA. Créez un profil société ou par programme avec vos pourcentages
                  contractuels (total 100 %) ; aucun pourcentage n’est imposé par l’application.
                </p>
              )}
            </section>
            <section>
              <h3>Permis, garantie et jalons par programme</h3>
              {data.projects
                .filter((p) => !p.archived_at)
                .map((project) => {
                  const c = data.compliance.find((x) => x.project_id === project.id)
                  const milestones = data.milestones.filter((m) => m.project_id === project.id)
                  return (
                    <details key={project.id}>
                      <summary>
                        <span>{project.name}</span>
                        <small>
                          Permis {c?.permit_number || 'non renseigné'}
                          {c?.permit_expires_at ? ' · expire ' + dateFR(c.permit_expires_at) : ''} ·
                          Garantie {c?.guarantee_reference || c?.guarantee_kind || 'non renseignée'}
                          {c?.guarantee_expires_at ? ' · expire ' + dateFR(c.guarantee_expires_at) : ''}
                        </small>
                      </summary>
                      {c?.guarantee_amount && (
                        <div className="listline">
                          <strong>Montant garanti</strong>
                          <span>{money(c.guarantee_amount)}</span>
                        </div>
                      )}
                      {milestones.map((m) => (
                        <div className="listline" key={m.id}>
                          <div>
                            <strong>
                              {m.sort_order}. {m.label}
                            </strong>
                            <small>
                              Clé {m.milestone_key}
                              {m.planned_at ? ' · prévu ' + dateFR(m.planned_at) : ''}
                              {m.reached_at ? ' · atteint ' + dateFR(m.reached_at) : ''}
                              {m.evidence_note ? ' · ' + m.evidence_note : ''}
                            </small>
                          </div>
                          <span className="badge">{label(m.status)}</span>
                          {!preview &&
                            m.status === 'PLANNED' &&
                            can(data.user.role, 'DAF', 'JURIDIQUE') && (
                              <>
                                <button
                                  className="btn primary"
                                  onClick={() => open('reachMilestone', undefined, m.id)}
                                >
                                  Constater atteint
                                </button>
                                <button
                                  className="iconbtn"
                                  aria-label={'Modifier ' + m.label}
                                  onClick={() => open('constructionMilestone', undefined, m.id)}
                                >
                                  <Pencil />
                                </button>
                                <button
                                  className="btn"
                                  onClick={() => open('cancelMilestone', undefined, m.id)}
                                >
                                  Annuler
                                </button>
                              </>
                            )}
                        </div>
                      ))}
                      {!milestones.length && <p className="empty">Aucun jalon chantier.</p>}
                      {!preview && can(data.user.role, 'DAF', 'JURIDIQUE') && (
                        <div className="actions">
                          <button
                            className="btn"
                            onClick={() => open('projectCompliance', undefined, project.id)}
                          >
                            <Pencil /> Permis & garantie
                          </button>
                          <button
                            className="btn"
                            onClick={() => open('constructionMilestone', undefined, project.id)}
                          >
                            <Plus /> Ajouter un jalon
                          </button>
                        </div>
                      )}
                    </details>
                  )
                })}
            </section>
          </>
        ) : tab === 'cheques' ? (
          <>
            <p>{COLLECTION_NOTICE}</p>
            {data.collectionSummary && (
              <section>
                <h3>Reste à recouvrer (société)</h3>
                <div className="listline">
                  <div>
                    <strong>{money(data.collectionSummary.remaining_cents / 100)}</strong>
                    <small>
                      couvert par chèques {money(data.collectionSummary.covered_cents / 100)} · reste net{' '}
                      {money(data.collectionSummary.net_cents / 100)} · dont échu{' '}
                      {money(data.collectionSummary.overdue_cents / 100)}
                    </small>
                    <small>
                      Portefeuille {money(data.collectionSummary.portfolio_cents / 100)} (
                      {data.collectionSummary.portfolio_count}) · échéances 30 j{' '}
                      {money(data.collectionSummary.due_30d_cents / 100)} · remis{' '}
                      {money(data.collectionSummary.remitted_cents / 100)} (
                      {data.collectionSummary.remitted_count}) · impayés{' '}
                      {money(data.collectionSummary.unpaid_cents / 100)} (
                      {data.collectionSummary.unpaid_count})
                    </small>
                  </div>
                </div>
              </section>
            )}
            {data.collectionAlerts.length > 0 && (
              <section>
                <h3>Alertes encaissement ({data.collectionAlerts.length})</h3>
                {data.collectionAlerts.slice(0, 20).map((a, i) => (
                  <p className="notice" key={i}>
                    <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>
                      {a.severity === 'danger' ? 'Urgent' : 'À vérifier'}
                    </span>{' '}
                    {a.message}
                  </p>
                ))}
              </section>
            )}
            <section>
              <h3>Portefeuille par échéance</h3>
              {data.cheques
                .filter((c) => ['IN_PORTFOLIO', 'REMITTED', 'UNPAID'].includes(c.status))
                .map((c) => {
                  const rec = data.recovery.find((v) => v.deal_id === c.deal_id)
                  return (
                    <div className="listline" key={c.id}>
                      <div>
                        <strong>
                          {c.instrument_kind === 'EFFET' ? 'Effet' : 'Chèque'} {c.cheque_number} ·{' '}
                          {money(c.amount)}
                        </strong>
                        <small>
                          {rec ? 'Lot ' + rec.lot_code + ' · ' + rec.client + ' · ' : ''}
                          {c.bank} · échéance {dateFR(c.due_at)} · reçu {dateFR(c.received_at)}
                          {c.unpaid_reason && c.status === 'UNPAID'
                            ? ' · impayé : ' + c.unpaid_reason
                            : ''}
                        </small>
                      </div>
                      <span className={'badge ' + (c.status === 'UNPAID' ? 'late' : '')}>
                        {chequeStatusLabel(c.status)}
                      </span>
                      {!preview &&
                        can(data.user.role, 'DAF', 'COMPTABLE') &&
                        c.status === 'REMITTED' && (
                          <>
                            <button
                              className="btn primary"
                              onClick={() => open('chequeOutcome', undefined, c.id, 'CLEARED')}
                            >
                              Encaissé
                            </button>
                            <button
                              className="btn danger"
                              onClick={() => open('chequeOutcome', undefined, c.id, 'UNPAID')}
                            >
                              Impayé
                            </button>
                          </>
                        )}
                      {!preview &&
                        can(data.user.role, 'DAF', 'COMPTABLE') &&
                        ['IN_PORTFOLIO', 'UNPAID'].includes(c.status) && (
                          <button className="btn" onClick={() => open('cancelCheque', undefined, c.id)}>
                            Annuler
                          </button>
                        )}
                    </div>
                  )
                })}
              {!data.cheques.some((c) => ['IN_PORTFOLIO', 'REMITTED', 'UNPAID'].includes(c.status)) && (
                <p className="empty">Aucun chèque en portefeuille, remis ou impayé.</p>
              )}
            </section>
            <section>
              <h3>Remises en banque</h3>
              {data.remittances.map((b) => (
                <div className="listline" key={b.id}>
                  <div>
                    <strong>
                      {b.reference} · {money(b.total_amount)}
                    </strong>
                    <small>
                      {b.bank} · déposée le {dateFR(b.deposited_at)} · {b.cheque_count} chèque(s)
                      {b.cancel_reason ? ' · annulée : ' + b.cancel_reason : ''}
                    </small>
                  </div>
                  <span className="badge">{chequeStatusLabel(b.status)}</span>
                  {!preview && can(data.user.role, 'DAF', 'COMPTABLE') && b.status === 'DEPOSITED' && (
                    <button
                      className="btn danger"
                      onClick={() => open('cancelRemittance', undefined, b.id)}
                    >
                      Annuler
                    </button>
                  )}
                </div>
              ))}
              {!data.remittances.length && <p className="empty">Aucune remise en banque.</p>}
            </section>
            <section>
              <h3>Reste à recouvrer par dossier</h3>
              {data.recovery
                .filter((rec) => rec.remaining_cents > 0)
                .sort((a, b) => b.net_cents - a.net_cents)
                .slice(0, 30)
                .map((rec) => (
                  <div className="listline" key={rec.deal_id}>
                    <div>
                      <strong>
                        Lot {rec.lot_code} · {rec.client}
                      </strong>
                      <small>
                        reste {money(rec.remaining_cents / 100)} · couvert{' '}
                        {money(rec.covered_cents / 100)} · net {money(rec.net_cents / 100)} · échu{' '}
                        {money(rec.overdue_cents / 100)}
                      </small>
                    </div>
                    <span className={'badge ' + (rec.overdue_cents > 0 ? 'late' : '')}>
                      {money(rec.net_cents / 100)}
                    </span>
                  </div>
                ))}
            </section>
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
