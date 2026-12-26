'use client'
import {
  Download,
  FileText,
  Check,
  Plus,
  Send,
  ShieldCheck,
  Paperclip,
  CalendarDays,
  Pencil,
} from 'lucide-react'
import { useApp } from './context'
import { can, dateFR, label, money, fmt } from '../lib/shared'
import { stat, type Row, type Act } from '../lib/model'
import { VEFA_NOTICE } from '../lib/vefa'
import { COLLECTION_NOTICE, chequeStatusLabel } from '../lib/cheques'
import { TITLE_NOTICE, quotePartText, titleEventLabel, titleStatusLabel } from '../lib/titles'
import { documentKindLabel, documentLanguageLabel } from '../lib/bilingual'
import { PRIVACY_NOTICE, consentPurposeLabel } from '../lib/privacy'
import { ESCROW_NOTICE, RESILIATION_NOTICE } from '../lib/cancellation'
import { DELIVERY_NOTICE, checklistItemStatusLabel, checklistStatusLabel, deliveryKindLabel, savPriorityLabel, savStatusLabel } from '../lib/delivery'
import { ALLOCATION_NOTICE, SHOWCASE_NOTICE, WHATSAPP_NOTICE, whatsappDraftStatusLabel } from '../lib/commercial'
export function Pair({ title, value }: { title: string; value?: string | number | null }) {
  return (
    <div className="pair">
      <span>{title}</span>
      <b>
        {value === null || value === undefined || value === '' ? (
          <span className="nd" title="Non disponible / non renseigné">
            nd
          </span>
        ) : (
          value
        )}
      </b>
    </div>
  )
}
function FileButtons({ a }: { a: Act }) {
  const { preview, pdf } = useApp()
  return (
    <div className="doc">
      <div className="flex items-center gap-2">
        <ShieldCheck size={18} />
        <b>SHA-256 vérifié</b>
      </div>
      <code>{a.sha256_hash}</code>
      {!preview ? (
        <div className="actions">
          <button className="btn" onClick={() => pdf(a.id)}>
            <FileText />
            Aperçu PDF
          </button>
          <button className="btn" onClick={() => pdf(a.id, true)}>
            <Download />
            Télécharger
          </button>
        </div>
      ) : (
        <small>Pièce fictive. Les PDF sont accessibles dans l’application après connexion.</small>
      )}
    </div>
  )
}
function SalesSection({ row: r }: { row: Row }) {
  const { open, role, data, preview } = useApp()
  const sales = !preview && can(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')
  const option = data.options.find((o) => o.unit_id === r.u.id && o.status === 'ACTIVE')
  const queue = data.waitlist.filter(
    (w) => w.unit_id === r.u.id && (w.status === 'WAITING' || w.status === 'OFFERED'),
  )
  const free = stat(r.u) === 'AVAILABLE' && !option
  if (!option && !queue.length && !sales) return null
  return (
    <section>
      <h3>Option & liste d’attente</h3>
      {option ? (
        <>
          <Pair title="Option en cours" value={option.client_name} />
          <Pair title="Prix convenu" value={money(option.agreed_price)} />
          {Number(option.deposit_amount) > 0 && (
            <Pair title="Dépôt prévu" value={money(option.deposit_amount)} />
          )}
          <Pair title="Expiration automatique" value={dateFR(option.expires_at)} />
          {sales && (
            <div className="actions">
              <button className="btn primary" onClick={() => open('convertOption', r, option.id)}>
                Convertir en dossier
              </button>
              <button className="btn" onClick={() => open('extendOption', r, option.id)}>
                Prolonger
              </button>
              <button className="btn danger" onClick={() => open('cancelOption', r, option.id)}>
                Annuler l’option
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="notice">
          {free
            ? 'Aucune option en cours sur ce lot.'
            : 'Lot engagé : les candidats peuvent s’inscrire en liste d’attente.'}
        </p>
      )}
      {queue.map((w, i) => (
        <div className="listline" key={w.id}>
          <div>
            <strong>
              {i + 1}. {w.client_name}
            </strong>
            <small>
              {label(w.status)}
              {w.status === 'OFFERED' && w.offer_expires_at
                ? ' · réponse avant le ' + dateFR(w.offer_expires_at)
                : ''}
              {w.agreed_price ? ' · ' + money(w.agreed_price) : ''}
              {w.client_phone ? ' · ' + w.client_phone : ''}
            </small>
          </div>
          {sales && (
            <button
              className="btn"
              onClick={() =>
                open('waitlistDecision', r, w.id, w.status === 'OFFERED' ? 'ACCEPT' : 'CANCEL')
              }
            >
              Décision
            </button>
          )}
        </div>
      ))}
      {sales && (
        <div className="actions">
          {free && !queue.length && (
            <button className="btn primary" onClick={() => open('option', r)}>
              <Plus /> Poser une option
            </button>
          )}
          {(!free || queue.length > 0) && (
            <button className="btn" onClick={() => open('waitlist', r)}>
              <Plus /> Inscrire en liste d’attente
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function DeliverySection({ row: r }: { row: Row }) {
  const { data, open, role, preview } = useApp()
  const d = r.d
  if (!d || !can(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF')) return null
  const checklists = data.delivery.checklists.filter((c) => c.deal_id === d.id)
  const savCases = data.delivery.savCases.filter((c) => c.deal_id === d.id)
  const writable = !preview && data.deliverySettings.delivery_enabled
  return (
    <section>
      <h3>Checklist dossier, livraison & SAV</h3>
      <p className="notice">{DELIVERY_NOTICE}</p>
      {!data.deliverySettings.delivery_enabled && <p className="notice">Désactivé dans les paramètres société.</p>}
      {checklists.map((c) => (
        <div key={c.id}>
          <div className="listline">
            <div>
              <strong>{c.title}</strong>
              <small>{deliveryKindLabel[c.kind as keyof typeof deliveryKindLabel]} · {checklistStatusLabel[c.status as keyof typeof checklistStatusLabel]} · {c.progress.done}/{c.progress.total} point(s){c.due_at ? ' · échéance ' + dateFR(c.due_at) : ''}{c.pv_reference ? ' · PV ' + c.pv_reference : ''}</small>
              {c.pv_sha256_hash && <small>PV SHA-256 · {c.pv_sha256_hash}</small>}
            </div>
            <span className="badge">{c.progress.percent} %</span>
          </div>
          {c.items.map((item) => (
            <div className="listline" key={item.id}>
              <div>
                <strong>{item.label}</strong>
                <small>{checklistItemStatusLabel[item.status as keyof typeof checklistItemStatusLabel]}{item.is_required ? ' · obligatoire' : ' · optionnel'}{item.due_at ? ' · ' + dateFR(item.due_at) : ''}{item.body ? ' · ' + item.body : ''}</small>
              </div>
              {writable && ['OPEN','IN_PROGRESS'].includes(c.status) && (
                <button className="btn" onClick={() => open('checklistItemUpdate', r, item.id, 'DONE:' + item.row_version)}>Mettre à jour</button>
              )}
            </div>
          ))}
          {writable && (
            <div className="actions">
              {['OPEN','IN_PROGRESS'].includes(c.status) && <button className="btn" onClick={() => open('checklistItemAdd', r, c.id)}>Ajouter un point</button>}
              <button className="btn" onClick={() => open('checklistTransition', r, c.id, (c.status === 'OPEN' ? 'IN_PROGRESS' : 'COMPLETED') + ':' + c.row_version)}>Transition</button>
              {c.kind === 'LIVRAISON' && c.status !== 'CANCELLED' && <button className="btn" onClick={() => open('checklistPv', r, c.id, ':' + c.row_version)}>Enregistrer le PV</button>}
            </div>
          )}
        </div>
      ))}
      {!checklists.length && <p className="empty">Aucune checklist sur ce dossier.</p>}
      {writable && (
        <div className="actions">
          <button className="btn primary" onClick={() => open('checklistCreate', r, undefined, 'DOSSIER')}>Checklist dossier</button>
          <button className="btn" onClick={() => open('checklistCreate', r, undefined, 'LIVRAISON')}>Checklist livraison</button>
          <button className="btn" onClick={() => open('savCreate', r)}>Ouvrir un SAV</button>
        </div>
      )}
      {savCases.map((sav) => (
        <div className="listline" key={sav.id}>
          <div>
            <strong>{sav.title}</strong>
            <small>{savStatusLabel[sav.status as keyof typeof savStatusLabel]} · priorité {savPriorityLabel[sav.priority as keyof typeof savPriorityLabel]}{sav.due_at ? ' · échéance ' + dateFR(sav.due_at) : ''} · {sav.body}</small>
          </div>
          {writable && !['CLOSED','CANCELLED'].includes(sav.status) && (
            <button className="btn" onClick={() => open('savTransition', r, sav.id, (sav.status === 'OPEN' ? 'IN_PROGRESS' : sav.status === 'IN_PROGRESS' ? 'RESOLVED' : 'CLOSED') + ':' + sav.row_version)}>Transition</button>
          )}
        </div>
      ))}
    </section>
  )
}

function CommercialSection({ row: r }: { row: Row }) {
  const { data, open, role, preview } = useApp()
  const flags = data.commercial.flags
  const allocations = data.commercial.allocations.filter((a) => a.unit_id === r.u.id)
  const showcase = data.commercial.showcaseUnits.find((x) => x.unit_id === r.u.id)
  const attribution = r.d
    ? data.commercial.attributions.find((a) => a.deal_id === r.d!.id)
    : undefined
  const drafts = r.d
    ? data.commercial.whatsappDrafts.filter((x) => x.deal_id === r.d!.id || x.client_id === r.d!.client_id)
    : []
  const writable = !preview && can(role, 'COMMERCIAL', 'DAF')
  if (!flags.agency_allocations && !flags.public_showcase && !flags.whatsapp_drafts && !allocations.length && !attribution)
    return null
  return (
    <section>
      <h3>Extension commerciale P3</h3>
      {flags.agency_allocations && (
        <>
          <p className="notice">{ALLOCATION_NOTICE}</p>
          {allocations.map((allocation) => (
            <div className="listline" key={allocation.id}>
              <div>
                <strong>{data.commercial.agencies.find((a) => a.id === allocation.agency_id)?.name || 'Agence'}</strong>
                <small>Allocation {allocation.derived.label.toLowerCase()} · {dateFR(allocation.starts_at)} → {dateFR(allocation.expires_at)} · non bloquante</small>
              </div>
            </div>
          ))}
          {!allocations.length && <p className="empty">Aucune allocation agence sur ce lot.</p>}
          {writable && (
            <div className="actions">
              <button className="btn" onClick={() => open('allocationCreate', r)}>Allouer à une agence</button>
              {r.d && !attribution && can(role, 'DAF') && (
                <button className="btn primary" onClick={() => open('attributionCreate', r)}>Attribuer le dossier</button>
              )}
            </div>
          )}
        </>
      )}
      {attribution && (
        <div>
          <Pair title="Agence attribuée" value={data.commercial.agencies.find((a) => a.id === attribution.agency_id)?.name} />
          <Pair title="Taux figé" value={attribution.commission_rate_pct + ' %'} />
          <Pair title="Base figée (prix convenu)" value={money(attribution.commission_base_amount)} />
          <Pair title="Encaissé débloqué" value={money(attribution.commission.released)} />
          <Pair title="Commission acquise" value={money(attribution.commission.earned)} />
          <Pair title="Déjà réglé (append-only)" value={money(attribution.commission.settled)} />
          <Pair title="Reste réglable" value={money(attribution.commission.remaining)} />
          {!preview && can(role, 'DAF', 'COMPTABLE') && attribution.commission.remaining_cents > 0 && (
            <div className="actions">
              <button className="btn primary" onClick={() => open('settlementCreate', r, attribution.id)}>Régler la commission</button>
            </div>
          )}
          {data.commercial.settlements.filter((x) => x.attribution_id === attribution.id).map((settlement) => (
            <div className="listline" key={settlement.id}>
              <strong>{money(settlement.amount)} · {settlement.reference}</strong>
              <small>{dateFR(settlement.paid_at)} · append-only</small>
            </div>
          ))}
        </div>
      )}
      {flags.public_showcase && (
        <>
          <p className="notice">{SHOWCASE_NOTICE}</p>
          <Pair title="Vitrine du lot" value={showcase?.is_published ? 'Publié' + (showcase.publish_price ? ' · prix publié' : ' · prix masqué') : 'Non publié'} />
          {writable && (
            <div className="actions">
              <button className="btn" onClick={() => open('showcaseUnit', r)}>Publication vitrine</button>
            </div>
          )}
        </>
      )}
      {flags.whatsapp_drafts && r.d && (
        <>
          <p className="notice">{WHATSAPP_NOTICE}</p>
          {drafts.map((draft) => (
            <div className="listline" key={draft.id}>
              <div>
                <strong>{whatsappDraftStatusLabel[draft.status as keyof typeof whatsappDraftStatusLabel]}</strong>
                <small>{draft.body}</small>
              </div>
              {!preview && draft.status === 'DRAFT' && (
                <button className="btn" onClick={() => open('whatsappDraftDiscard', r, draft.id, String(draft.row_version))}>Abandonner</button>
              )}
            </div>
          ))}
          {!preview && can(role, 'COMMERCIAL', 'JURIDIQUE', 'DAF') && (
            <div className="actions">
              <button className="btn" onClick={() => open('recordConsent', r, r.d!.client_id, 'WHATSAPP')}>Consentement WHATSAPP</button>
              <button className="btn primary" onClick={() => open('whatsappDraftCreate', r)}>Préparer un brouillon</button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function ComplianceSection({ row: r }: { row: Row }) {
  const { data, open, role, preview } = useApp()
  const c = data.compliance.find((x) => x.project_id === r.p.id)
  const alerts = data.vefaAlerts.filter((a) => a.project_id === r.p.id && !a.deal_id)
  return (
    <section>
      <h3>Permis & garantie du programme</h3>
      <Pair title="Permis de construire" value={c?.permit_number} />
      <Pair
        title="Expiration du permis"
        value={c?.permit_expires_at ? dateFR(c.permit_expires_at) : null}
      />
      <Pair title="Garantie d’achèvement" value={c?.guarantee_reference || c?.guarantee_kind} />
      <Pair title="Émetteur" value={c?.guarantee_issuer} />
      <Pair
        title="Expiration de la garantie"
        value={c?.guarantee_expires_at ? dateFR(c.guarantee_expires_at) : null}
      />
      {alerts.map((a, i) => (
        <p className="notice" key={i}>
          {a.message}
        </p>
      ))}
      {!preview && can(role, 'DAF', 'JURIDIQUE') && (
        <button className="btn" onClick={() => open('projectCompliance', r, r.p.id)}>
          <Pencil /> Permis & garantie
        </button>
      )}
    </section>
  )
}
function VefaSection({ row: r }: { row: Row }) {
  const { data, open, role, preview } = useApp()
  const d = r.d
  if (!d || !can(role, 'DAF', 'COMPTABLE', 'JURIDIQUE')) return null
  const lines = data.installments
    .filter((i) => i.deal_id === d.id)
    .sort((a, b) => a.sort_order - b.sort_order)
  const calls = data.fundCalls.filter((c) => c.deal_id === d.id)
  const paid = data.vefaPaid.find((v) => v.deal_id === d.id)
  const pre = data.prenotations.find((v) => v.deal_id === d.id)
  const alerts = data.vefaAlerts.filter((a) => a.deal_id === d.id)
  const live = ['DRAFT', 'ACTIVE'].includes(d.status)
  const preLabel =
    pre?.status === 'REQUESTED'
      ? 'Demandée'
      : pre
        ? label(pre.status)
        : paid && paid.paid_pct >= paid.threshold_pct
          ? 'À demander'
          : 'Seuil non atteint'
  return (
    <section>
      <h3>Échéancier VEFA & appels de fonds</h3>
      <Pair
        title="% payé"
        value={
          paid
            ? paid.paid_pct.toLocaleString('fr-FR') +
              ' % · seuil prénotation ' +
              paid.threshold_pct.toLocaleString('fr-FR') +
              ' %'
            : null
        }
      />
      <Pair title="Prénotation" value={preLabel + (pre?.reference ? ' · ' + pre.reference : '')} />
      {alerts.map((a, i) => (
        <p className="notice" key={i}>
          {a.message}
        </p>
      ))}
      {lines.map((line) => (
        <div className="listline" key={line.id}>
          <div>
            <strong>
              {line.sort_order}. {line.label} · {Number(line.percent).toLocaleString('fr-FR')} %
            </strong>
            <small>
              {money(line.amount)} · payé {money(line.paid_amount)}
              {Number(line.cheque_amount) > 0
                ? ' · couvert par chèques ' + money(line.cheque_amount)
                : ''}{' '}
              · reste net {money(line.remaining_amount)}
              {line.due_at ? ' · échéance ' + dateFR(line.due_at) : ''}
              {line.overdue ? ' · EN RETARD' : ''}
            </small>
          </div>
          <span className={'badge ' + (line.overdue ? 'late' : '')}>{label(line.status)}</span>
          {!preview &&
            live &&
            line.status === 'PLANNED' &&
            Number(line.remaining_amount) > 0 &&
            can(role, 'DAF', 'COMPTABLE') && (
              <button className="btn" onClick={() => open('issueFundCall', r, line.id)}>
                <Send /> Appeler
              </button>
            )}
        </div>
      ))}
      {!lines.length && (
        <p className="notice">
          Aucun échéancier généré. Il faut un profil VEFA actif (programme ou société) dans Paramètres →
          VEFA & jalons.
        </p>
      )}
      {calls.map((call) => (
        <div className="listline" key={call.id}>
          <div>
            <strong>
              {call.reference} · {money(call.amount)}
            </strong>
            <small>
              Émis le {dateFR(call.issued_at)} · échéance {dateFR(call.due_at)}
              {call.cancel_reason ? ' · annulé : ' + call.cancel_reason : ''}
            </small>
          </div>
          <span className="badge">{label(call.status)}</span>
          {!preview && call.status === 'ISSUED' && can(role, 'DAF', 'COMPTABLE') && (
            <button className="btn danger" onClick={() => open('cancelFundCall', r, call.id)}>
              Annuler
            </button>
          )}
        </div>
      ))}
      {!preview && live && (
        <div className="actions">
          {can(role, 'DAF', 'COMPTABLE', 'JURIDIQUE') && (
            <button className="btn primary" onClick={() => open('generateSchedule', r)}>
              {lines.length ? 'Régénérer l’échéancier' : 'Générer l’échéancier'}
            </button>
          )}
          {can(role, 'DAF', 'JURIDIQUE') && (
            <button className="btn" onClick={() => open('prenotation', r)}>
              Prénotation
            </button>
          )}
        </div>
      )}
      <small className="notice">{VEFA_NOTICE}</small>
    </section>
  )
}

function TitleSection({ row: r }: { row: Row }) {
  const { data, open, role, preview } = useApp()
  const title = data.titles.find((x) => x.unit_id === r.u.id)
  const events = data.titleEvents.filter((x) => x.unit_id === r.u.id)
  const mortgage = data.mortgages.find((m) => m.unit_id === r.u.id)
  const alerts = data.titleAlerts.filter((a) => a.unit_id === r.u.id)
  const quote =
    title?.quote_part_numerator && title?.quote_part_denominator
      ? quotePartText({
          numerator: title.quote_part_numerator,
          denominator: title.quote_part_denominator,
        })?.text
      : null
  return (
    <section>
      <h3>Suivi TF & mainlevées</h3>
      <Pair title="TF mère" value={r.p.tf_mere} />
      <Pair title="Étape foncière" value={titleStatusLabel(title?.status || 'MOTHER_ONLY')} />
      <Pair title="TF individuel" value={title?.tf_individuel || r.u.tf_individuel} />
      <Pair title="Quote-part" value={quote} />
      <Pair title="Éclatement demandé" value={title?.split_requested_at ? dateFR(title.split_requested_at) : null} />
      <Pair title="Éclatement enregistré" value={title?.split_registered_at ? dateFR(title.split_registered_at) : null} />
      <Pair title="Réquisition ANCFCC" value={title?.requisition_no} />
      <Pair title="Conservation" value={title?.conservation} />
      <Pair title="Hypothèque" value={label(r.u.mortgage_status)} />
      {mortgage && (
        <>
          <Pair title="Banque" value={mortgage.bank} />
          <Pair title="Référence hypothèque" value={mortgage.reference} />
          <Pair title="Mainlevée demandée" value={mortgage.requested_at ? dateFR(mortgage.requested_at) : null} />
          <Pair title="Mainlevée reçue" value={mortgage.released_at ? dateFR(mortgage.released_at) : null} />
        </>
      )}
      {alerts.map((a, i) => (
        <p className="notice" key={i}>
          {a.message}
        </p>
      ))}
      {events.slice(0, 8).map((e) => (
        <div className="listline" key={e.id}>
          <div>
            <strong>{titleEventLabel(e.kind)}</strong>
            <small>
              {dateFR(e.event_at)}
              {e.reference ? ' · ' + e.reference : ''}
              {e.note ? ' · ' + e.note : ''}
            </small>
          </div>
        </div>
      ))}
      {!preview && can(role, 'JURIDIQUE') && (
        <div className="actions">
          <button className="btn primary" onClick={() => open('titleTracking', r)}>
            <Pencil /> Suivi TF / éclatement
          </button>
          <button className="btn" onClick={() => open('titleEvent', r)}>
            <Plus /> Événement foncier
          </button>
          <button className="btn" onClick={() => open('mortgage', r)}>
            Hypothèque et mainlevée
          </button>
        </div>
      )}
      <small className="notice">{TITLE_NOTICE}</small>
    </section>
  )
}

function BuyerSection({ row: r }: { row: Row }) {
  const { data, open, role, preview } = useApp()
  const d = r.d
  if (!d) return null
  const client = data.clients.find((c) => c.id === d.client_id)
  const access = data.portalAccess.find((a) => a.deal_id === d.id && a.status === 'ACTIVE')
  const requests = data.portalRequests.filter((x) => x.deal_id === d.id)
  const documents = data.generatedDocuments.filter((x) => x.deal_id === d.id)
  const consents = data.consents.filter((c) => c.client_id === d.client_id)
  const latestConsent = (purpose: string) => consents.find((c) => c.purpose === purpose)
  const staff = !preview && can(role, 'DAF', 'JURIDIQUE')
  return (
    <section>
      <h3>Acquéreur, portail & documents FR/AR</h3>
      <Pair title="Téléphone" value={client?.phone} />
      <Pair title="E-mail" value={client?.email} />
      <Pair title="CIN (masquée)" value={client?.cin_masked || 'Non enregistrée'} />
      <Pair
        title="Portail acquéreur"
        value={
          access
            ? 'Actif jusqu’au ' + dateFR(access.expires_at) + ' · ' + access.access_count + ' accès'
            : 'Aucun accès actif'
        }
      />
      {['SALE_MANAGEMENT', 'PORTAL', 'DOCUMENT_SHARING', 'MARKETING'].map((purpose) => {
        const consent = latestConsent(purpose)
        return (
          <Pair
            key={purpose}
            title={consentPurposeLabel(purpose)}
            value={
              consent
                ? label(consent.status) + ' · ' + dateFR(consent.created_at) + ' · notice ' + consent.notice_version
                : 'Non recueilli'
            }
          />
        )
      })}
      {requests.slice(0, 6).map((req) => (
        <div className="listline" key={req.id}>
          <div>
            <strong>
              {label(req.kind)} · {req.subject}
            </strong>
            <small>
              {dateFR(req.created_at)} · {req.body}
              {req.response ? ' · Réponse : ' + req.response : ''}
            </small>
          </div>
          <span className="badge">{label(req.status)}</span>
          {!preview && can(role, 'DAF', 'JURIDIQUE', 'COMMERCIAL') && req.status !== 'CLOSED' && (
            <button className="btn" onClick={() => open('portalRequestReply', r, req.id)}>
              Répondre
            </button>
          )}
        </div>
      ))}
      {documents.slice(0, 8).map((doc) => (
        <details className="notice" key={doc.id}>
          <summary>
            {doc.reference} · {documentKindLabel(doc.kind)} · {documentLanguageLabel(doc.language)} ·{' '}
            {label(doc.status)}
            {doc.shared_with_buyer ? ' · partagé au portail' : ''}
          </summary>
          <p>
            <strong>{doc.title}</strong>
          </p>
          <pre
            className="documentBody"
            dir={doc.language === 'AR' ? 'rtl' : 'ltr'}
            lang={doc.language === 'AR' ? 'ar' : 'fr'}
          >
            {doc.body}
          </pre>
          <small>SHA-256 · {doc.sha256_hash}</small>
          {staff && doc.status === 'ISSUED' && (
            <div className="actions">
              <button
                className="btn"
                onClick={() => open('shareGeneratedDocument', r, doc.id, doc.shared_with_buyer ? 'no' : 'yes')}
              >
                {doc.shared_with_buyer ? 'Retirer du portail' : 'Partager au portail'}
              </button>
              <button className="btn danger" onClick={() => open('cancelGeneratedDocument', r, doc.id)}>
                Annuler
              </button>
            </div>
          )}
        </details>
      ))}
      {staff && (
        <div className="actions">
          <button className="btn" onClick={() => open('clientContact', r, d.client_id)}>
            Coordonnées
          </button>
          <button className="btn" onClick={() => open('setClientCin', r, d.client_id)}>
            {client?.has_cin ? 'Remplacer la CIN' : 'Enregistrer la CIN'}
          </button>
          {client?.has_cin && (
            <>
              <button className="btn" onClick={() => open('revealClientCin', r, d.client_id)}>
                Révéler la CIN
              </button>
              <button className="btn danger" onClick={() => open('clearClientCin', r, d.client_id)}>
                Effacer la CIN
              </button>
            </>
          )}
          <button className="btn" onClick={() => open('recordConsent', r, d.client_id)}>
            Consentement 09-08
          </button>
          {d.status !== 'CANCELLED' && (
            <button className="btn primary" onClick={() => open('portalAccess', r)}>
              {access ? 'Renouveler le lien portail' : 'Créer le lien portail'}
            </button>
          )}
          {access && (
            <button className="btn danger" onClick={() => open('revokePortalAccess', r, access.id)}>
              Révoquer le portail
            </button>
          )}
          <button className="btn primary" onClick={() => open('generateDocument', r)}>
            <Plus /> Document FR/AR
          </button>
          <button className="btn" onClick={() => open('exportClientData', r, d.client_id)}>
            Export 09-08
          </button>
          {role === 'ADMIN' && !client?.anonymized_at && (
            <button className="btn danger" onClick={() => open('anonymizeClient', r, d.client_id)}>
              Anonymiser
            </button>
          )}
        </div>
      )}
      <small className="notice">{PRIVACY_NOTICE}</small>
    </section>
  )
}

export default function Detail({ row: r }: { row: Row }) {
  const { open, role, data, rows, preview, page } = useApp()
  const { d, a, u } = r,
    legal = can(role, 'JURIDIQUE') && !preview,
    cash = can(role, 'COMPTABLE') && !preview
  const mortgage = data.mortgages.find((m) => m.unit_id === u.id)
  const live = d && ['ACTIVE', 'DRAFT'].includes(d.status)
  const acts = d ? data.acts.filter((x) => x.deal_id === d.id) : []
  const current = acts.find((x) => !x.superseded_at),
    pending = !!(current && !current.validated_at)
  const next = (
    { AVAILABLE: 'COMPROMIS', COMPROMIS: 'ACTE_VENTE', SOLD: 'EXPEDITION' } as Record<string, string>
  )[u.status]
  const record = d ? rows.deals.find((q) => q.id === d.id) : undefined
  const linked = rows.deals.filter((q) => q.u.id === u.id)
  function extras(entity: string, obj: Act | Row['u'] | NonNullable<Row['d']>) {
    const defs = data.fields.filter((f) => !f.is_archived && f.entity_type === entity)
    if (!defs.length) return null
    return (
      <section>
        <h3>Colonnes · {label(entity)}</h3>
        {defs.map((f) => {
          const v = obj.custom_data[f.field_key]
          return (
            <Pair
              title={f.label}
              key={f.id}
              value={typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : String(v ?? '')}
            />
          )
        })}
        {legal && !(entity === 'notary_acts' && (obj as Act).validated_at) && (
          <button className="btn" onClick={() => open('custom', r, obj.id, entity)}>
            <Pencil />
            Modifier les valeurs
          </button>
        )}
      </section>
    )
  }
  return (
    <div className="detail">
      <div className="summarycard">
        <span className={'badge ' + stat(u)}>{label(stat(u))}</span>
        <h2>
          {u.lot_code} · {r.p.name}
        </h2>
        <p>
          {u.kind} · {fmt(u.area)} m² · {r.p.city}
        </p>
      </div>
      {!d ? (
        <>
          <Pair title="Titre foncier mère" value={r.p.tf_mere} />
          <Pair title="Titre individuel" value={u.tf_individuel} />
          <Pair title="Prix de base" value={money(u.base_price)} />
          <Pair title="Hypothèque" value={label(u.mortgage_status)} />
          {mortgage && (
            <>
              <Pair title="Banque" value={mortgage.bank} />
              <Pair title="Référence" value={mortgage.reference} />
              <Pair title="Demande" value={dateFR(mortgage.requested_at)} />
              <Pair title="Mainlevée" value={dateFR(mortgage.released_at)} />
            </>
          )}
          <div className="actions">
            {!preview && can(role, 'DAF', 'JURIDIQUE') && (
              <button className="btn" onClick={() => open('correctUnit', r)}>
                <Pencil /> Corriger prix / surface
              </button>
            )}
            {legal && (
              <button className="btn" onClick={() => open('mortgage', r)}>
                Hypothèque et mainlevée
              </button>
            )}
            {!preview && can(role, 'COMMERCIAL', 'JURIDIQUE') && stat(u) === 'AVAILABLE' && (
              <button className="btn primary" onClick={() => open('deal', r)}>
                <Plus />
                Nouveau dossier
              </button>
            )}
          </div>
          <TitleSection row={r} />
          <SalesSection row={r} />
          <CommercialSection row={r} />
          <ComplianceSection row={r} />
          {extras('units', u)}
          {linked.length > 0 && (
            <section>
              <h3>Dossiers du lot</h3>
              {linked.map((q) => (
                <button key={q.id} className="listline" onClick={() => open('detail', q)}>
                  <strong>{q.client}</strong>
                  <span className="badge">{label(q.d!.status)}</span>
                </button>
              ))}
            </section>
          )}
        </>
      ) : (
        <>
          <section>
            <h3>{r.client}</h3>
            {!preview && can(role, 'DAF') && d.status !== 'CANCELLED' && (
              <button className="btn" onClick={() => open('correctDeal', r)}>
                <Pencil /> Corriger prix / acquéreur
              </button>
            )}
            <Pair title="Étude notariale" value={r.notary} />
            <Pair title="Prix convenu" value={money(d.agreed_price)} />
            <Pair title="Dossier" value={label(d.status)} />
            <Pair title="Échéance du compromis" value={dateFR(d.compromis_deadline)} />
            {d.cancellation_reason && (
              <>
                <Pair title="Motif de résiliation" value={d.cancellation_reason} />
                <Pair title="Indemnité retenue" value={money(d.penalty_retained)} />
              </>
            )}
            {!preview &&
              current?.act_type === 'RESILIATION' &&
              ((pending && can(role, 'JURIDIQUE', 'DAF')) ||
                (d.status === 'CANCELLED' && can(role, 'DAF'))) && (
                <>
                  <p className="notice">{RESILIATION_NOTICE}</p>
                  <button className="btn" onClick={() => open('cancelResiliation', r, current.id)}>
                    Annuler la résiliation
                  </button>
                </>
              )}
          </section>
          {page !== 'finance' && can(role, 'JURIDIQUE', 'DAF') && (
            <>
              {a && (
                <section>
                  <h3>
                    {label(a.act_type)}{' '}
                    <span className={'badge ' + r.state}>
                      {a.validated_at ? 'Validé' : label(r.state)}
                    </span>
                  </h3>
                  <Pair title="Référence" value={a.ref_number} />
                  <Pair title="Envoi" value={dateFR(a.sent_at)} />
                  <Pair title="Dernière relance" value={dateFR(a.reminded_at)} />
                  {!a.received_at && (
                    <Pair
                      title="Délai d’attente"
                      value={r.age + ' jours' + (r.late ? ' · à relancer' : '')}
                    />
                  )}
                  <Pair title="Signature" value={dateFR(a.signed_at)} />
                  <Pair title="Enregistrement" value={dateFR(a.registered_at)} />
                  <Pair title="Réception" value={dateFR(a.received_at)} />
                  {a.dgi_receipt_number && <Pair title="Reçu DGI" value={a.dgi_receipt_number} />}
                  {a.ancfcc_requisition_no && (
                    <Pair title="Réquisition ANCFCC" value={a.ancfcc_requisition_no} />
                  )}
                  {a.sha256_hash && <FileButtons a={a} />}
                  {data.notifications
                    .filter((n) => n.act_id === a.id)
                    .map((n) => (
                      <details key={n.id} className="notice">
                        <summary>
                          Relance {label(n.status).toLowerCase()} · {dateFR(n.prepared_at)} ·{' '}
                          {n.recipient_email || 'e-mail notaire manquant'}
                        </summary>
                        <p>
                          <strong>{n.subject}</strong>
                        </p>
                        <p style={{ whiteSpace: 'pre-wrap' }}>{n.body}</p>
                        <small>
                          Préparée et journalisée uniquement : aucun envoi externe.
                          {n.discard_reason ? ' Motif d’abandon : ' + n.discard_reason : ''}
                        </small>
                        {!preview && n.status === 'PREPARED' && can(role, 'JURIDIQUE', 'DAF') && (
                          <div className="actions">
                            <button className="btn" onClick={() => open('discardNotification', r, n.id)}>
                              Abandonner
                            </button>
                          </div>
                        )}
                      </details>
                    ))}
                  {!preview && pending && a.id === current?.id && (
                    <div className="actions">
                      {legal && (
                        <>
                          <button className="btn" onClick={() => open('tracking', r)}>
                            <CalendarDays />
                            Dates et références
                          </button>
                          {!a.received_at && (
                            <button className="btn" onClick={() => open('remind', r)}>
                              <Send />
                              Tracer une relance
                            </button>
                          )}
                          {!a.received_at && (
                            <button className="btn" onClick={() => open('prepareNotaryReminder', r)}>
                              <Send />
                              Préparer la relance
                            </button>
                          )}
                          {!a.sha256_hash && (
                            <button className="btn" onClick={() => open('upload', r)}>
                              <Paperclip />
                              Déposer le PDF
                            </button>
                          )}
                        </>
                      )}
                      {can(role, a.act_type === 'RESILIATION' ? 'DAF' : 'JURIDIQUE') && (
                        <button className="btn primary" onClick={() => open('validate', r)}>
                          <Check />
                          Valider l’acte
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}
              {legal && live && record && (
                <div className="actions">
                  {!pending && next && (
                    <button className="btn primary" onClick={() => open('act', record, undefined, next)}>
                      <Plus />
                      {label(next)}
                    </button>
                  )}
                  {current?.act_type !== 'RESILIATION' && (
                    <button
                      className="btn danger"
                      onClick={() => open('act', record, undefined, 'RESILIATION')}
                    >
                      Préparer une résiliation
                    </button>
                  )}
                </div>
              )}
              {acts.length > 1 && (
                <section>
                  <h3>Historique des actes</h3>
                  {acts.map((x) => (
                    <div className="listline" key={x.id}>
                      <div>
                        <strong>{label(x.act_type)}</strong>
                        <small>
                          {x.undone_at ? 'Annulé' : x.superseded_at ? 'Remplacé' : x.validated_at ? 'Validé' : 'En cours'} ·{' '}
                          {dateFR(x.sent_at)}
                        </small>
                      </div>
                      {x.sha256_hash && !preview && (
                        <button
                          className="btn"
                          onClick={() =>
                            open(
                              'detail',
                              rows.vault.find((q) => q.id === x.id)!,
                            )
                          }
                        >
                          <FileText />
                          Détail
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              )}
              {a && extras('notary_acts', a)}
            </>
          )}
          {can(role, 'DAF', 'COMPTABLE') && (
            <section>
              <h3>Situation financière</h3>
              <Pair title="Encaissé" value={money(r.received)} />
              <Pair title="En séquestre" value={money(r.escrow)} />
              <Pair title="Solde dû" value={money(r.balance)} />
              <Pair title="TVA sur encaissements" value={money(r.vat)} />
              {d.status === 'CANCELLED' && (
                <p className="notice">
                  Vérifiez les restitutions et les éventuelles indemnités hors de ce solde.{' '}
                  {ESCROW_NOTICE}
                </p>
              )}
              {data.payments
                .filter((m) => m.deal_id === d.id)
                .map((m) => (
                  <div className="listline" key={m.id}>
                    <div>
                      <strong>
                        {money(m.amount)} · {m.method}
                      </strong>
                      <small>
                        {dateFR(m.paid_at)} · {m.reference} · TVA {money(m.vat_amount)}
                      </small>
                      <small>
                        {m.is_released ? 'Encaissé le ' + dateFR(m.released_at) : 'En séquestre'}
                      </small>
                    </div>
                    {cash && d.status !== 'CANCELLED' && (!m.is_released || can(role, 'DAF')) && (
                      <button className="btn" onClick={() => open('correctPayment', r, m.id)}>
                        <Pencil /> Corriger
                      </button>
                    )}
                    {!m.is_released &&
                      !preview &&
                      (d.status !== 'CANCELLED'
                        ? cash
                        : data.settings.escrow_release_after_cancel &&
                          can(role, 'DAF', 'COMPTABLE')) && (
                        <button className="btn" onClick={() => open('release', r, m.id)}>
                          Débloquer
                        </button>
                      )}
                  </div>
                ))}
              {cash && d.status !== 'CANCELLED' && r.balance > 0 && (
                <button className="btn primary" onClick={() => open('payment', r)}>
                  <Plus />
                  Paiement
                </button>
              )}
              <h3>Chèques, remises & reste à recouvrer</h3>
              {(() => {
                const rec = data.recovery.find((v) => v.deal_id === d.id)
                if (!rec) return null
                const dh = (cents: number) => money(cents / 100)
                return (
                  <>
                    <Pair title="Reste à recouvrer" value={dh(rec.remaining_cents)} />
                    <Pair title="En portefeuille" value={dh(rec.portfolio_cents)} />
                    <Pair title="Remis en banque" value={dh(rec.remitted_cents)} />
                    <Pair title="Impayés" value={dh(rec.unpaid_cents)} />
                    <Pair title="Reste net non couvert" value={dh(rec.net_cents)} />
                    <Pair title="Dont échu" value={dh(rec.overdue_cents)} />
                  </>
                )
              })()}
              {data.cheques
                .filter((c) => c.deal_id === d.id)
                .map((c) => (
                  <div className="listline" key={c.id}>
                    <div>
                      <strong>
                        {c.instrument_kind === 'EFFET' ? 'Effet' : 'Chèque'} {c.cheque_number} ·{' '}
                        {money(c.amount)}
                      </strong>
                      <small>
                        {c.bank}
                        {c.drawer_name ? ' · tireur ' + c.drawer_name : ''} · reçu{' '}
                        {dateFR(c.received_at)} · échéance {dateFR(c.due_at)}
                        {c.remittance_id
                          ? ' · remise ' +
                            (data.remittances.find((b) => b.id === c.remittance_id)?.reference || '')
                          : ''}
                        {c.cleared_at ? ' · encaissé le ' + dateFR(c.cleared_at) : ''}
                        {c.unpaid_reason && c.status === 'UNPAID'
                          ? ' · impayé : ' + c.unpaid_reason
                          : ''}
                        {c.cancel_reason ? ' · annulé : ' + c.cancel_reason : ''}
                      </small>
                    </div>
                    <span className={'badge ' + (c.status === 'UNPAID' ? 'late' : '')}>
                      {chequeStatusLabel(c.status)}
                    </span>
                    {!preview && can(role, 'DAF', 'COMPTABLE') && c.status === 'REMITTED' && (
                      <>
                        <button
                          className="btn primary"
                          onClick={() => open('chequeOutcome', r, c.id, 'CLEARED')}
                        >
                          Encaissé
                        </button>
                        <button
                          className="btn danger"
                          onClick={() => open('chequeOutcome', r, c.id, 'UNPAID')}
                        >
                          Impayé
                        </button>
                      </>
                    )}
                    {!preview &&
                      can(role, 'DAF', 'COMPTABLE') &&
                      ['IN_PORTFOLIO', 'UNPAID'].includes(c.status) && (
                        <button className="btn" onClick={() => open('cancelCheque', r, c.id)}>
                          Annuler
                        </button>
                      )}
                  </div>
                ))}
              {!preview && can(role, 'DAF', 'COMPTABLE') && d.status !== 'CANCELLED' && (
                <div className="actions">
                  {r.recoveryNet > 0 && (
                    <button className="btn primary" onClick={() => open('cheque', r)}>
                      <Plus /> Recevoir un chèque / effet
                    </button>
                  )}
                  {data.cheques.some((c) => ['IN_PORTFOLIO', 'UNPAID'].includes(c.status)) && (
                    <button className="btn" onClick={() => open('bankRemittance', r)}>
                      <Send /> Remise en banque
                    </button>
                  )}
                </div>
              )}
              <small className="notice">{COLLECTION_NOTICE}</small>
            </section>
          )}
          <DeliverySection row={r} />
          <CommercialSection row={r} />
          <VefaSection row={r} />
          <TitleSection row={r} />
          <BuyerSection row={r} />
          <ComplianceSection row={r} />
          <SalesSection row={r} />
          {extras('deals', d)}
        </>
      )}
    </div>
  )
}
