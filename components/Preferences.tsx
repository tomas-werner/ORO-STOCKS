'use client'
import { Pencil, Plus, Server, MonitorCheck } from 'lucide-react'
import { useApp, downloadBlob } from './context'
import { ALERT_CENTER_NOTICE, alertCategoryLabel } from '../lib/alerts'
import { ACCOUNTING_NOTICE } from '../lib/accounting'
import { ORPHAN_NOTICE } from '../lib/orphans'
import { can, dateFR, label, money } from '../lib/shared'
import { VEFA_NOTICE } from '../lib/vefa'
import { COLLECTION_NOTICE, chequeStatusLabel } from '../lib/cheques'
import { TITLE_NOTICE, quotePartText, titleStatusLabel } from '../lib/titles'
import { DOCUMENT_NOTICE, documentKindLabel, documentLanguageLabel } from '../lib/bilingual'
import { PRIVACY_NOTICE, consentPurposeLabel } from '../lib/privacy'
import { AUTONOMY_NOTICE, STARTER_DOCUMENTS, STARTER_VEFA_PROFILES, STARTER_VIEWS } from '../lib/autonomy'
import {
  DELIVERY_NOTICE,
  checklistItemStatusLabel,
  checklistStatusLabel,
  defaultSteps,
  deliveryKindLabel,
  savStatusLabel,
} from '../lib/delivery'
import { eventText } from './Home'
import { FISCAL_NOTICE, fiscalStatusLabel } from '../lib/fiscal'
import { PASSKEY_NOTICE } from '../lib/passkeys'
import {
  ALLOCATION_NOTICE,
  COMMERCIAL_NOTICE,
  EOI_NOTICE,
  SHOWCASE_NOTICE,
  WHATSAPP_NOTICE,
  agencyStatusLabel,
  campaignStatusLabel,
  commercialFlagLabel,
  eoiStatusLabel,
  whatsappDraftStatusLabel,
} from '../lib/commercial'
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
  titles: 'Suivi TF & mainlevées',
  documents: 'Documents FR/AR',
  delivery: 'Livraison & SAV',
  commercial: 'Extension commerciale P3',
  portal: 'Portail & SAV',
  privacy: 'Loi 09-08',
  integrations: 'Connexions',
  autonomy: 'Autonomie & modèles',
  alerts: "Centre d'alertes",
  accounting: 'Exports comptables',
}
export default function Preferences() {
  const { filter, setFilter, data, open, preview, save, send, notify, go, rows } = useApp()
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
          {tab === 'documents' && !preview && can(data.user.role, 'DAF', 'JURIDIQUE') && (
            <button className="btn primary" onClick={() => open('documentTemplate')}>
              <Plus />
              Nouveau modèle FR/AR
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
            tab !== 'titles' &&
            tab !== 'documents' &&
            tab !== 'portal' &&
            tab !== 'privacy' &&
            tab !== 'notifications' &&
            tab !== 'accounting' &&
            tab !== 'alerts' &&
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
            {!preview && (
              <section>
                <h3>Mon second facteur (TOTP)</h3>
                <p>
                  {data.user.totp_enabled
                    ? 'Activé pour cette société : le code à 6 chiffres de votre application d’authentification est exigé à chaque connexion. Téléphone perdu : un administrateur peut réinitialiser votre second facteur (motif et audit), puis vous vous ré-enrôlez ici.'
                    : data.user.totp_pending
                      ? 'Enrôlement commencé : confirmez avec le code à 6 chiffres de votre application pour activer le second facteur sur cette société.'
                      : 'Non activé pour cette société. Activez-le pour exiger un code à 6 chiffres en plus du navigateur autorisé à chaque connexion.'}
                </p>
                <div className="actions">
                  {!data.user.totp_enabled && (
                    <button className="btn primary" onClick={() => open('totpEnroll')}>
                      {data.user.totp_pending ? 'Générer un nouveau secret' : 'Activer le second facteur'}
                    </button>
                  )}
                  {data.user.totp_pending && (
                    <button className="btn" onClick={() => open('totpConfirm')}>
                      Confirmer avec le code
                    </button>
                  )}
                  {data.user.totp_enabled && (
                    <button className="btn danger" onClick={() => open('totpDisable')}>
                      Désactiver
                    </button>
                  )}
                </div>
              </section>
            )}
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
                        <td>
                          {label(u.role)}
                          <small>{u.totp_enabled_at ? ' · TOTP activé' : ' · TOTP non activé'}</small>
                        </td>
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
                              {u.totp_enabled_at && (
                                <button
                                  className="btn"
                                  onClick={() => open('totpReset', undefined, u.id)}
                                >
                                  Réinitialiser TOTP
                                </button>
                              )}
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
              ['Durée d’accès portail acquéreur', data.settings.portal_access_days + ' jours'],
              ['Alerte TF / mainlevée', data.settings.title_alert_days + ' jours'],
              ['Version de la notice loi 09-08', data.settings.privacy_notice_version],
              [
                'Fenêtre d’annulation d’une résiliation validée',
                data.settings.resiliation_undo_days === 0
                  ? 'Interdite (0 jour)'
                  : data.settings.resiliation_undo_days + ' jours',
              ],
              [
                'Déblocage du séquestre après résiliation',
                data.settings.escrow_release_after_cancel
                  ? 'Autorisé, tracé' +
                    (data.settings.escrow_release_reason_required ? ', motif obligatoire' : '')
                  : 'Interdit',
              ],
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

        ) : tab === 'titles' ? (
          <>
            <p>{TITLE_NOTICE}</p>
            {data.titleAlerts.length > 0 && (
              <section>
                <h3>Alertes foncières ({data.titleAlerts.length})</h3>
                {data.titleAlerts.slice(0, 20).map((a, i) => (
                  <p className="notice" key={i}>
                    <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>
                      {a.severity === 'danger' ? 'Urgent' : 'À vérifier'}
                    </span>{' '}
                    {a.message}
                  </p>
                ))}
              </section>
            )}
            {data.projects.map((project) => (
              <details key={project.id} open>
                <summary>
                  <span>
                    {project.name} · TF mère {project.tf_mere}
                  </span>
                  <small>
                    {data.titles.filter((x) => data.units.find((u) => u.id === x.unit_id)?.project_id === project.id && x.tf_individuel).length}
                    {' / '}
                    {data.units.filter((u) => u.project_id === project.id).length} TF individuels
                  </small>
                </summary>
                {data.units
                  .filter((u) => u.project_id === project.id)
                  .map((unit) => {
                    const title = data.titles.find((x) => x.unit_id === unit.id)
                    const quote =
                      title?.quote_part_numerator && title?.quote_part_denominator
                        ? quotePartText({
                            numerator: title.quote_part_numerator,
                            denominator: title.quote_part_denominator,
                          })?.text
                        : null
                    return (
                      <div className="listline" key={unit.id}>
                        <div>
                          <strong>
                            {unit.lot_code} · {titleStatusLabel(title?.status || 'MOTHER_ONLY')}
                          </strong>
                          <small>
                            TF individuel {title?.tf_individuel || unit.tf_individuel || '—'}
                            {quote ? ' · quote-part ' + quote : ''}
                            {title?.requisition_no ? ' · réquisition ' + title.requisition_no : ''}
                            {' · hypothèque ' + label(unit.mortgage_status)}
                          </small>
                        </div>
                        <span className="badge">{label(unit.status)}</span>
                      </div>
                    )
                  })}
              </details>
            ))}
            <small className="notice">
              Le suivi se modifie depuis la fiche du lot ou du dossier (Suivi TF & mainlevées).
            </small>
          </>
        ) : tab === 'documents' ? (
          <>
            <p>{DOCUMENT_NOTICE}</p>
            <section>
              <h3>Modèles du promoteur</h3>
              {data.documentTemplates.map((template) => (
                <details key={template.id}>
                  <summary>
                    <span>
                      {template.name} · {documentKindLabel(template.kind)} ·{' '}
                      {documentLanguageLabel(template.language)}
                    </span>
                    <small>{template.is_active ? 'Actif' : 'Archivé'} · {template.title}</small>
                  </summary>
                  <pre
                    className="documentBody"
                    dir={template.language === 'AR' ? 'rtl' : 'ltr'}
                    lang={template.language === 'AR' ? 'ar' : 'fr'}
                  >
                    {template.body}
                  </pre>
                  {!preview && can(data.user.role, 'DAF', 'JURIDIQUE') && (
                    <button className="btn" onClick={() => open('documentTemplate', undefined, template.id)}>
                      <Pencil /> Modifier
                    </button>
                  )}
                </details>
              ))}
              {!data.documentTemplates.length && (
                <p className="empty">
                  Aucun modèle personnalisé : les modèles intégrés FR/AR (appel de fonds, reçu, relevé
                  de solde, confirmation de réservation) sont utilisés.
                </p>
              )}
            </section>
            <section>
              <h3>Documents générés récents</h3>
              {data.generatedDocuments.slice(0, 30).map((doc) => (
                <div className="listline" key={doc.id}>
                  <div>
                    <strong>
                      {doc.reference} · {documentKindLabel(doc.kind)} ·{' '}
                      {documentLanguageLabel(doc.language)}
                    </strong>
                    <small>
                      {doc.title} · {dateFR(doc.created_at)}
                      {doc.shared_with_buyer ? ' · partagé au portail' : ''}
                    </small>
                  </div>
                  <span className="badge">{label(doc.status)}</span>
                </div>
              ))}
              {!data.generatedDocuments.length && <p className="empty">Aucun document généré.</p>}
            </section>
          </>
        ) : tab === 'delivery' ? (
          <>
            <p>{DELIVERY_NOTICE}</p>
            <p>
              Une checklist dossier et une checklist livraison actives au plus par dossier, points
              ajustables un par un (libellé, caractère obligatoire, échéance, réserve décrite), PV
              de livraison tracé par référence, date et empreinte SHA-256, et cas SAV internes
              rattachés au dossier, à une réserve ou à une demande portail. Délai SAV par défaut,
              exigence de PV et modèles d’étapes sont des paramètres de votre société ; les
              modèles ci-dessous sont les modèles de départ, remplaçables par les vôtres.
            </p>
            <section>
              <h3>Paramètres et encours</h3>
              <div className="listline"><strong>Activation</strong><span>{data.deliverySettings.delivery_enabled ? 'Activée' : 'Désactivée'} · PV {data.deliverySettings.delivery_pv_required ? 'obligatoire' : 'optionnel'} · délai SAV {data.deliverySettings.sav_default_due_days} jour(s)</span></div>
              <div className="listline"><strong>Checklists actives</strong><span>{data.delivery.checklists.filter((c) => ['OPEN','IN_PROGRESS'].includes(c.status)).length} / {data.delivery.checklists.length}</span></div>
              <div className="listline"><strong>Cas SAV ouverts</strong><span>{data.delivery.savCases.filter((c) => ['OPEN','IN_PROGRESS'].includes(c.status)).length} / {data.delivery.savCases.length}</span></div>
              {!preview && can(data.user.role, 'DAF') && <button className="btn primary" onClick={() => open('deliverySettings')}>Modifier les paramètres</button>}
              <p className="notice">Créez et traitez les checklists et cas SAV depuis la fiche de chaque dossier.</p>
            </section>
            {(['DOSSIER', 'LIVRAISON'] as const).map((kind) => (
              <section key={kind}>
                <h3>{deliveryKindLabel[kind]} — modèle de départ</h3>
                {defaultSteps(kind).map((step) => (
                  <div className="listline" key={step.key}>
                    <strong>{step.label}</strong>
                    <span className="badge">{step.required ? 'Obligatoire' : 'Optionnel'}</span>
                  </div>
                ))}
              </section>
            ))}
            <section>
              <h3>Statuts</h3>
              <div className="listline">
                <strong>Checklist</strong>
                <span>{Object.values(checklistStatusLabel).join(' · ')}</span>
              </div>
              <div className="listline">
                <strong>Point</strong>
                <span>{Object.values(checklistItemStatusLabel).join(' · ')}</span>
              </div>
              <div className="listline">
                <strong>Cas SAV</strong>
                <span>{Object.values(savStatusLabel).join(' · ')}</span>
              </div>
            </section>
          </>
        ) : tab === 'commercial' ? (
          <>
            <p>{COMMERCIAL_NOTICE}</p>
            <section>
              <h3>Drapeaux société (fermés par défaut)</h3>
              {(Object.keys(commercialFlagLabel) as (keyof typeof commercialFlagLabel)[]).map((flag) => (
                <div className="listline" key={flag}>
                  <strong>{commercialFlagLabel[flag]}</strong>
                  <span className="badge">{data.commercial.flags[flag] ? 'Activé' : 'Fermé'}</span>
                </div>
              ))}
              <div className="listline">
                <strong>Adresse publique vitrine</strong>
                <span>{data.commercial.flags.public_showcase_slug ? '/vitrine/' + data.commercial.flags.public_showcase_slug : 'nd'}</span>
              </div>
              {!preview && can(data.user.role, 'DAF') && (
                <button className="btn primary" onClick={() => open('commercialFlags')}>Modifier les drapeaux</button>
              )}
            </section>
            <section>
              <h3>Agences & allocations non bloquantes</h3>
              <p className="notice">{ALLOCATION_NOTICE}</p>
              {data.commercial.agencies.map((agency) => (
                <div className="listline" key={agency.id}>
                  <div>
                    <strong>{agency.name}</strong>
                    <small>{agencyStatusLabel[agency.status as keyof typeof agencyStatusLabel]}{agency.contact_name ? ' · ' + agency.contact_name : ''}</small>
                  </div>
                  {!preview && data.commercial.flags.agency_allocations && agency.status === 'ACTIVE' && (
                    <button className="btn" onClick={() => open('agencyArchive', undefined, agency.id, String(agency.row_version))}>Archiver</button>
                  )}
                </div>
              ))}
              {!data.commercial.agencies.length && <p className="empty">Aucune agence.</p>}
              {data.commercial.allocations.slice(0, 50).map((allocation) => (
                <div className="listline" key={allocation.id}>
                  <div>
                    <strong>{data.commercial.agencies.find((a) => a.id === allocation.agency_id)?.name || 'Agence'} · lot {data.units.find((u) => u.id === allocation.unit_id)?.lot_code || 'nd'}</strong>
                    <small>{allocation.derived.label} · {dateFR(allocation.starts_at)} → {dateFR(allocation.expires_at)} · non bloquante</small>
                  </div>
                  {!preview && allocation.status === 'ACTIVE' && (
                    <button className="btn" onClick={() => open('allocationCancel', undefined, allocation.id, String(allocation.row_version))}>Annuler</button>
                  )}
                </div>
              ))}
              {!preview && data.commercial.flags.agency_allocations && (
                <div className="actions">
                  <button className="btn primary" onClick={() => open('agencyCreate')}>Nouvelle agence</button>
                  <button className="btn" onClick={() => open('allocationCreate')}>Allouer un lot</button>
                </div>
              )}
            </section>
            <section>
              <h3>File de lancement EOI</h3>
              <p className="notice">{EOI_NOTICE}</p>
              {data.commercial.campaigns.map((campaign) => (
                <div key={campaign.id}>
                  <div className="listline">
                    <div>
                      <strong>{campaign.name}</strong>
                      <small>{campaignStatusLabel[campaign.status as keyof typeof campaignStatusLabel]} · {data.commercial.eoiEntries.filter((e) => e.campaign_id === campaign.id && e.rank).length} en file</small>
                    </div>
                    {!preview && data.commercial.flags.launch_eoi && ['DRAFT', 'OPEN'].includes(campaign.status) && (
                      <button className="btn" onClick={() => open('campaignTransition', undefined, campaign.id, (campaign.status === 'DRAFT' ? 'OPEN' : 'CLOSED') + ':' + campaign.row_version)}>
                        {campaign.status === 'DRAFT' ? 'Ouvrir' : 'Clôturer'}
                      </button>
                    )}
                  </div>
                  {data.commercial.eoiEntries.filter((e) => e.campaign_id === campaign.id).slice(0, 50).map((entry) => (
                    <div className="listline" key={entry.id}>
                      <div>
                        <strong>{entry.rank ? '#' + entry.rank + ' · ' : ''}{entry.full_name}</strong>
                        <small>{eoiStatusLabel[entry.status as keyof typeof eoiStatusLabel]} · {new Date(entry.queued_at).toLocaleString('fr-FR')} · sans acompte ni droit</small>
                      </div>
                      {!preview && ['QUEUED', 'CONTACTED'].includes(entry.status) && (
                        <button className="btn" onClick={() => open('eoiTransition', undefined, entry.id, (entry.status === 'QUEUED' ? 'CONTACTED' : 'CLOSED') + ':' + entry.row_version)}>Transition</button>
                      )}
                    </div>
                  ))}
                </div>
              ))}
              {!data.commercial.campaigns.length && <p className="empty">Aucune campagne EOI.</p>}
              {!preview && data.commercial.flags.launch_eoi && (
                <div className="actions">
                  <button className="btn primary" onClick={() => open('campaignCreate')}>Nouvelle campagne</button>
                  <button className="btn" onClick={() => open('eoiCreate')}>Inscrire en file</button>
                </div>
              )}
            </section>
            <section>
              <h3>Vitrine publique</h3>
              <p className="notice">{SHOWCASE_NOTICE}</p>
              {data.commercial.showcaseUnits.map((row) => (
                <div className="listline" key={row.id}>
                  <strong>Lot {data.units.find((u) => u.id === row.unit_id)?.lot_code || 'nd'}</strong>
                  <span>{row.is_published ? 'Publié' : 'Non publié'} · prix {row.publish_price ? 'publié' : 'masqué'}</span>
                </div>
              ))}
              {!data.commercial.showcaseUnits.length && <p className="empty">Aucun lot publié : publiez depuis la fiche de chaque lot.</p>}
            </section>
            <section>
              <h3>Brouillons WhatsApp consentis</h3>
              <p className="notice">{WHATSAPP_NOTICE}</p>
              {data.commercial.whatsappDrafts.slice(0, 50).map((draft) => (
                <div className="listline" key={draft.id}>
                  <div>
                    <strong>{data.clients.find((c) => c.id === draft.client_id)?.name || 'Acquéreur'}</strong>
                    <small>{whatsappDraftStatusLabel[draft.status as keyof typeof whatsappDraftStatusLabel]} · jamais envoyé · {draft.body}</small>
                  </div>
                  {!preview && draft.status === 'DRAFT' && (
                    <button className="btn" onClick={() => open('whatsappDraftDiscard', undefined, draft.id, String(draft.row_version))}>Abandonner</button>
                  )}
                </div>
              ))}
              {!data.commercial.whatsappDrafts.length && <p className="empty">Aucun brouillon : préparez-en depuis la fiche dossier, consentement WHATSAPP accordé requis.</p>}
            </section>
          </>
        ) : tab === 'portal' ? (
          <>
            <p>
              Liens personnels par dossier, valables {data.settings.portal_access_days} jours par
              défaut (paramétrable), révocables immédiatement. L’acquéreur accepte la notice loi
              09-08 avant de voir avancement, échéances, paiements, documents partagés et SAV.
              Aucun envoi externe : transmettez le lien par votre canal habituel.
            </p>
            <section>
              <h3>Demandes ouvertes</h3>
              {data.portalRequests
                .filter((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS')
                .map((req) => (
                  <div className="listline" key={req.id}>
                    <div>
                      <strong>
                        {label(req.kind)} · {req.subject}
                      </strong>
                      <small>
                        {data.clients.find((c) => c.id === req.client_id)?.name || ''} ·{' '}
                        {dateFR(req.created_at)} · {req.body}
                      </small>
                    </div>
                    <span className="badge">{label(req.status)}</span>
                    {!preview && (
                      <button className="btn" onClick={() => open('portalRequestReply', undefined, req.id)}>
                        Répondre
                      </button>
                    )}
                  </div>
                ))}
              {!data.portalRequests.some((r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS') && (
                <p className="empty">Aucune demande portail ouverte.</p>
              )}
            </section>
            <section>
              <h3>Accès portail</h3>
              {data.portalAccess.slice(0, 50).map((access) => (
                <div className="listline" key={access.id}>
                  <div>
                    <strong>{data.clients.find((c) => c.id === access.client_id)?.name || 'Acquéreur'}</strong>
                    <small>
                      {label(access.status)} · expire {dateFR(access.expires_at)} ·{' '}
                      {access.access_count} accès
                      {access.last_access_at ? ' · dernier ' + dateFR(access.last_access_at) : ''}
                      {access.consent_at ? ' · consentement ' + dateFR(access.consent_at) : ''}
                    </small>
                  </div>
                  <span className="badge">{label(access.status)}</span>
                  {!preview && access.status === 'ACTIVE' && can(data.user.role, 'DAF', 'JURIDIQUE') && (
                    <button className="btn danger" onClick={() => open('revokePortalAccess', undefined, access.id)}>
                      Révoquer
                    </button>
                  )}
                </div>
              ))}
              {!data.portalAccess.length && <p className="empty">Aucun accès portail créé.</p>}
            </section>
          </>
        ) : tab === 'privacy' ? (
          <>
            <p>{PRIVACY_NOTICE}</p>
            <section>
              <h3>Acquéreurs et CIN masquées</h3>
              {data.clients.slice(0, 100).map((client) => (
                <div className="listline" key={client.id}>
                  <div>
                    <strong>{client.name}</strong>
                    <small>
                      CIN {client.cin_masked || 'non enregistrée'}
                      {client.email ? ' · ' + client.email : ''}
                      {client.anonymized_at ? ' · anonymisé le ' + dateFR(client.anonymized_at) : ''}
                      {' · '}
                      {['SALE_MANAGEMENT', 'PORTAL', 'DOCUMENT_SHARING', 'MARKETING']
                        .map((purpose) => {
                          const consent = data.consents.find(
                            (c) => c.client_id === client.id && c.purpose === purpose,
                          )
                          return (
                            consentPurposeLabel(purpose) +
                            ' : ' +
                            (consent ? label(consent.status) : 'non recueilli')
                          )
                        })
                        .join(' · ')}
                    </small>
                  </div>
                  {!preview && can(data.user.role, 'DAF', 'JURIDIQUE') && !client.anonymized_at && (
                    <div className="actions">
                      <button className="btn" onClick={() => open('recordConsent', undefined, client.id)}>
                        Consentement
                      </button>
                      <button className="btn" onClick={() => open('exportClientData', undefined, client.id)}>
                        Export
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {!data.clients.length && <p className="empty">Aucun acquéreur.</p>}
            </section>
            <section>
              <h3>Journal d’accès (CIN, export, anonymisation, portail)</h3>
              {data.privacyJournal.map((entry) => (
                <div className="listline" key={entry.id}>
                  <div>
                    <strong>{entry.action}</strong>
                    <small>
                      {entry.actor || 'Portail / système'} ·{' '}
                      {new Date(entry.created_at).toLocaleString('fr-FR', {
                        timeZone: 'Africa/Casablanca',
                      })}
                      {typeof entry.details.reason === 'string' ? ' · ' + entry.details.reason : ''}
                    </small>
                  </div>
                  <span className="badge">{label(entry.entity)}</span>
                </div>
              ))}
              {!data.privacyJournal.length && <p className="empty">Aucun accès journalisé.</p>}
            </section>
          </>
        ) : tab === 'autonomy' ? (
          <>
            <p>{AUTONOMY_NOTICE}</p>
            <section>
              <h3>Documents prêts à l’emploi</h3>
              <p>
                {STARTER_DOCUMENTS.length} modèles intégrés : appel de fonds, reçu, relevé de solde,
                confirmation de réservation et document libre, en français, arabe et bilingue.
                Personnalisez-les dans l’onglet Documents FR/AR.
              </p>
            </section>
            <section>
              <h3>Profils VEFA exemples</h3>
              {STARTER_VEFA_PROFILES.map((p) => (
                <div className="listline" key={p.name}>
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {p.lines.map((l) => l.label + ' ' + l.percent + ' %').join(' · ')} — {p.notice}
                    </small>
                  </div>
                </div>
              ))}
              <p>Recopiez un exemple dans VEFA &amp; jalons, puis ajustez les pourcentages à votre programme.</p>
            </section>
            <section>
              <h3>Vues par défaut par rôle</h3>
              {Object.entries(STARTER_VIEWS).map(([role, views]) => (
                <div className="listline" key={role}>
                  <div>
                    <strong>{label(role)}</strong>
                    <small>{views.map((v) => v.name).join(' · ')}</small>
                  </div>
                </div>
              ))}
            </section>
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
        ) : tab === 'alerts' ? (
          <>
            <p>{ALERT_CENTER_NOTICE}</p>
            <p className="notice">{data.alertCenter.filter((a) => !a.acked).length} alerte(s) non acquittée(s) · {data.alertCenter.length} au total. Actions directes ci-dessous, acquittement journalisé.</p>
            {data.alertCenter.map((a) => (
              <div className="listline" key={a.id}>
                <div>
                  <strong>{a.message}</strong>
                  <small>{alertCategoryLabel[a.category]}{a.due_at ? ' · échéance ' + dateFR(a.due_at) : ''}{a.acked ? ' · acquittée' : ''}</small>
                </div>
                <span className={'badge ' + (a.severity === 'danger' ? 'late' : 'waiting')}>{a.severity === 'danger' ? 'Urgent' : 'À vérifier'}</span>
                {!preview && (
                  <>
                    <button className="btn" onClick={() => {
                      if (a.action.kind === 'settings') go('settings', a.action.target)
                      else { const row = a.action.kind === 'deal' ? rows.deals.find((r) => r.id === a.action.target) : rows.units.find((r) => r.u.id === a.action.target); if (row) open('detail', row) }
                    }}>{a.action.label}</button>
                    {!a.acked && <button className="btn" onClick={() => save({ action: 'alertAck', alert_id: a.id }, 'Alerte acquittée et journalisée')}>Acquitter</button>}
                  </>
                )}
              </div>
            ))}
            {!data.alertCenter.length && <p className="empty">Aucune alerte interne en cours.</p>}
            <section>
              <h3>Journal du centre d’alertes</h3>
              {data.alertJournal.map((j) => (
                <div className="listline" key={j.id}><div><strong>{j.action === 'ALERT_ACK' ? 'Acquittement' : j.action === 'ORPHAN_CLEANUP' ? 'Nettoyage orphelins' : 'Export comptable'}</strong>
                <small>{j.actor || '—'} · {dateFR(j.created_at)} · {String(j.details.alert_id || j.details.reason || ((j.details.from || '') + ' → ' + (j.details.to || '')))}</small></div></div>
              ))}
              {!data.alertJournal.length && <p className="empty">Aucune entrée de journal pour le moment.</p>}
            </section>
          </>
        ) : tab === 'accounting' ? (
          <>
            <p>{ACCOUNTING_NOTICE}</p>
            <p className="notice">Journaux par période : ventes, encaissements, TVA sur encaissements, séquestres (entrées et déblocages). Libellé société : « {data.settings.accounting_export_label} » (Paramètres → Règles de vente). Export journalisé, rôles DAF/COMPTABLE/ADMIN.</p>
            <section>
              <h3>Exercices (souple)</h3>
              <p className="notice">{FISCAL_NOTICE}</p>
              <p className="notice">{PASSKEY_NOTICE}</p>
              {data.fiscalYears.length === 0 && <p className="empty">Aucun exercice : comportement historique, export par période libre.</p>}
              {data.fiscalYears.map((y) => (
                <div className="listline" key={y.id}>
                  <strong>{y.label} · {dateFR(y.starts_at)} → {dateFR(y.ends_at)}</strong>
                  <span>{fiscalStatusLabel[y.status as 'OPEN' | 'CLOSED'] || y.status}{y.close_reference ? ' · ' + y.close_reference : ''}{y.close_sha256_hash ? ' · SHA-256 ' + y.close_sha256_hash.slice(0, 12) + '…' : ''}</span>
                  {!preview && can(data.user.role, 'DAF', 'COMPTABLE') && y.status === 'OPEN' && (
                    <button className="btn" onClick={() => save({ action: 'fiscalYearClose', id: y.id, row_version: y.row_version }, 'Exercice clôturé en référence')}>Clôturer en référence</button>
                  )}
                  {!preview && can(data.user.role, 'DAF') && y.status === 'CLOSED' && (
                    <button className="btn" onClick={() => { const reason = prompt('Motif de réouverture'); if (reason) save({ action: 'fiscalYearReopen', id: y.id, row_version: y.row_version, reason }, 'Exercice rouvert') }}>Rouvrir</button>
                  )}
                </div>
              ))}
              {!preview && can(data.user.role, 'DAF', 'COMPTABLE') && (
                <form onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget);
                  await save({ action: 'fiscalYearCreate', label: f.get('label'), starts_at: f.get('starts_at'), ends_at: f.get('ends_at') }, 'Exercice créé'); e.currentTarget.reset() }}>
                  <label className="control"><span>Libellé</span><input name="label" required maxLength={80} placeholder="2026" /></label>
                  <label className="control"><span>Début</span><input type="date" name="starts_at" required /></label>
                  <label className="control"><span>Fin</span><input type="date" name="ends_at" required /></label>
                  <button className="btn primary" type="submit">Créer l’exercice</button>
                </form>
              )}
            </section>
            <section>
              <h3>Export complet anti-lock-in</h3>
              <p className="notice">Manifeste JSON + un CSV par entité de votre société, dans un ZIP lisible sans ORO-STOCKS. Secrets, jetons et CIN en clair exclus ; export journalisé, rôles DAF/ADMIN.</p>
              {!preview && can(data.user.role, 'DAF') && (
                <button className="btn primary" onClick={async () => {
                  try {
                    const blob = await (await send('export', { kind: 'full' })).blob()
                    downloadBlob(blob, 'ORO-STOCKS-export-complet.zip')
                    notify('Export complet généré et journalisé')
                  } catch (err) { notify((err as Error).message, true) }
                }}>Télécharger l’export complet ZIP</button>
              )}
            </section>
            {!preview && can(data.user.role, 'DAF', 'COMPTABLE') ? (
              <form onSubmit={async (e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                const format = String(f.get('format'))
                try {
                  const blob = await (await send('export', { kind: 'accounting', from: f.get('from'), to: f.get('to'), format, journals: f.getAll('journals'), fiscal_year_id: f.get('fiscal_year_id') || null })).blob()
                  downloadBlob(blob, 'ORO-STOCKS-comptabilite.' + format)
                  notify('Export comptable généré et journalisé')
                } catch (err) { notify((err as Error).message, true) }
              }}>
                <label className="control"><span>Début de période</span><input type="date" name="from" required defaultValue={data.day.slice(0, 8) + '01'} /></label>
                <label className="control"><span>Fin de période</span><input type="date" name="to" required defaultValue={data.day} /></label>
                <label className="control"><span>Exercice (optionnel, remplace la période)</span>
                  <select name="fiscal_year_id" defaultValue=""><option value="">Période libre ci-dessus</option>
                    {data.fiscalYears.map((y) => <option key={y.id} value={y.id}>{y.label} ({y.starts_at} → {y.ends_at})</option>)}
                  </select></label>
                <label className="control"><span>Format</span><select name="format" defaultValue="xlsx"><option value="xlsx">XLSX (une feuille par journal + notice)</option><option value="csv">CSV</option></select></label>
                {['VENTES','ENCAISSEMENTS','TVA','SEQUESTRES'].map((j) => (
                  <label className="control" key={j}><span>{j}</span><input type="checkbox" name="journals" value={j} defaultChecked /></label>
                ))}
                <button className="btn primary" type="submit">Exporter la période</button>
              </form>
            ) : <p className="empty">{preview ? 'Aperçu lecture seule : export désactivé.' : 'Réservé aux rôles DAF, COMPTABLE et ADMIN.'}</p>}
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
                      cinEncryption: 'Chiffrement CIN (CIN_ENCRYPTION_KEY)',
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
            {data.user.role === 'ADMIN' && (
              <section>
                <h3>Nettoyage des orphelins encadré</h3>
                <p>{ORPHAN_NOTICE}</p>
                <p className="notice">1. Lancez le rapport en lecture seule : <code>npm run orphans:report</code>. 2. Collez ci-dessous les identifiants <code>immo/…</code> du rapport, un par ligne. La suppression revérifie les références en base, exige motif + confirmation, et est journalisée. Jamais automatique. {data.settings.orphan_cleanup_enabled ? '' : 'Actuellement désactivé dans les paramètres de la société.'}</p>
                <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save({ action: 'orphanCleanup', public_ids: String(f.get('public_ids')).split(/\s+/).filter(Boolean), reason: f.get('reason'), confirmation: f.get('confirmation') }, 'Nettoyage encadré effectué et journalisé') }}>
                  <label className="control"><span>Identifiants orphelins (un par ligne)</span><textarea name="public_ids" required rows={4} /></label>
                  <label className="control"><span>Motif</span><input name="reason" required minLength={8} /></label>
                  <label className="control"><span>Confirmation (tapez SUPPRIMER)</span><input name="confirmation" required /></label>
                  <button className="btn" type="submit" disabled={!data.settings.orphan_cleanup_enabled}>Supprimer ces orphelins</button>
                </form>
              </section>
            )}
          </>
        ) : (
          <>
            {(lists[tab as keyof typeof lists] || []).map((r) => (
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
            {!(lists[tab as keyof typeof lists] || []).length && <p className="empty">Aucun élément enregistré.</p>}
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
