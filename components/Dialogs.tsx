'use client'
import React, { useEffect, useRef, useState } from 'react'
import { X, ArrowLeft } from 'lucide-react'
import { type Dialog, useApp } from './context'
import { can, kinds, roles, scopes, types, label, today, money } from '../lib/shared'
import { VEFA_NOTICE } from '../lib/vefa'
import { COLLECTION_NOTICE, chequeStatusLabel } from '../lib/cheques'
import { TITLE_NOTICE, TITLE_EVENT_KINDS, titleEventLabel, titleStatusLabel } from '../lib/titles'
import { DOCUMENT_NOTICE, DOCUMENT_KINDS, documentKindLabel, documentLanguageLabel, documentKeys } from '../lib/bilingual'
import { PRIVACY_NOTICE, CONSENT_PURPOSES, consentPurposeLabel } from '../lib/privacy'
import { explainImportError } from '../lib/autonomy'
import type { ImportSimulation } from '../lib/import-export'
import { ESCROW_NOTICE, RESILIATION_NOTICE } from '../lib/cancellation'
import { downloadBlob } from './context'
import { columns, stat, type Grid } from '../lib/model'
import Detail from './Detail'
import { ALLOCATION_NOTICE, COMMERCIAL_NOTICE, EOI_NOTICE, SHOWCASE_NOTICE, WHATSAPP_NOTICE } from '../lib/commercial'
type Choice = string | [string, string]
type Spec = {
  key: string
  title: string
  type?: string
  value?: string | number | null
  opts?: Choice[]
  optional?: boolean
  max?: string
  disabled?: boolean
}
const titles: Record<string, string> = {
  detail: 'Fiche détaillée',
  columns: 'Colonnes & Vues',
  act: 'Nouvel acte',
  tracking: 'Dates et références',
  validate: 'Valider l’acte',
  upload: 'Déposer un PDF',
  remind: 'Enregistrer une relance',
  deal: 'Nouveau dossier',
  unit: 'Ajouter un lot',
  project: 'Projet',
  notary: 'Notaire',
  user: 'Compte autorisé',
  approveDevice: 'Autoriser un appareil',
  revokeDevice: 'Révoquer un appareil',
  field: 'Colonne personnalisée',
  custom: 'Valeurs personnalisées',
  payment: 'Saisir un paiement',
  release: 'Débloquer le séquestre',
  mortgage: 'Hypothèque et mainlevée',
  import: 'Importer des lots',
  correctUnit: 'Corriger le lot',
  correctDeal: 'Corriger le dossier',
  correctPayment: 'Corriger le paiement',
  archive: 'Archiver / restaurer',
  option: 'Poser une option',
  cancelOption: 'Annuler l’option',
  extendOption: 'Prolonger l’option',
  convertOption: 'Convertir en dossier',
  waitlist: 'Liste d’attente',
  waitlistDecision: 'Décision liste d’attente',
  businessSettings: 'Règles de vente',
  prepareNotaryReminders: 'Préparer les relances notaire',
  prepareNotaryReminder: 'Préparer la relance',
  discardNotification: 'Abandonner la relance préparée',
  vefaProfile: 'Profil VEFA paramétrable',
  archiveVefaProfile: 'Archiver le profil VEFA',
  projectCompliance: 'Permis de construire & garantie',
  constructionMilestone: 'Jalon chantier',
  reachMilestone: 'Constater le jalon atteint',
  cancelMilestone: 'Annuler le jalon',
  generateSchedule: 'Générer l’échéancier VEFA',
  issueFundCall: 'Émettre l’appel de fonds',
  cancelFundCall: 'Annuler l’appel de fonds',
  prenotation: 'Prénotation',
  cheque: 'Recevoir un chèque / effet',
  cancelCheque: 'Annuler le chèque / effet',
  bankRemittance: 'Remise en banque',
  cancelRemittance: 'Annuler la remise',
  chequeOutcome: 'Sort bancaire du chèque',
  titleTracking: 'Suivi TF du lot',
  titleEvent: 'Événement foncier',
  documentTemplate: 'Modèle de document FR/AR',
  generateDocument: 'Générer un document FR/AR',
  cancelGeneratedDocument: 'Annuler le document généré',
  shareGeneratedDocument: 'Partage portail du document',
  portalAccess: 'Accès portail acquéreur',
  revokePortalAccess: 'Révoquer l’accès portail',
  portalRequestReply: 'Répondre à la demande portail',
  clientContact: 'Coordonnées acquéreur',
  setClientCin: 'Enregistrer la CIN (chiffrée)',
  clearClientCin: 'Effacer la CIN',
  revealClientCin: 'Révéler la CIN',
  recordConsent: 'Consentement loi 09-08',
  exportClientData: 'Export des données acquéreur',
  anonymizeClient: 'Anonymiser l’acquéreur',
  cancelResiliation: 'Annuler la résiliation',
  totpEnroll: 'Activer le second facteur (TOTP)',
  totpConfirm: 'Confirmer le second facteur',
  totpDisable: 'Désactiver le second facteur',
  totpReset: 'Réinitialiser le second facteur',
  deliverySettings: 'Paramètres livraison & SAV',
  checklistCreate: 'Créer une checklist',
  checklistItemAdd: 'Ajouter un point',
  checklistItemUpdate: 'Mettre à jour le point',
  checklistTransition: 'Transition checklist',
  checklistPv: 'Enregistrer le PV',
  savCreate: 'Ouvrir un cas SAV',
  savTransition: 'Transition SAV',
  commercialFlags: 'Extension commerciale — drapeaux société',
  agencyCreate: 'Nouvelle agence',
  agencyArchive: 'Archiver l’agence',
  allocationCreate: 'Allouer le lot à une agence (non bloquant)',
  allocationCancel: 'Annuler l’allocation',
  attributionCreate: 'Attribuer le dossier à une agence',
  settlementCreate: 'Régler une commission acquise',
  campaignCreate: 'Nouvelle campagne EOI',
  campaignTransition: 'Transition campagne EOI',
  eoiCreate: 'Inscrire en file EOI',
  eoiTransition: 'Transition inscription EOI',
  showcaseUnit: 'Publication vitrine du lot',
  whatsappDraftCreate: 'Préparer un brouillon WhatsApp (aucun envoi)',
  whatsappDraftDiscard: 'Abandonner le brouillon WhatsApp',
}
function Input({ f, onChange }: { f: Spec; onChange?: (v: string) => void }) {
  const common = {
    id: 'ps-' + f.key,
    name: f.key,
    defaultValue: f.value ?? '',
    required: !f.optional,
    disabled: f.disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange?.(e.target.value),
  }
  return (
    <label className="control">
      <span>
        {f.title}
        {f.optional && <small> · facultatif</small>}
      </span>
      {f.type === 'textarea' ? (
        <textarea
          id={'ps-' + f.key}
          name={f.key}
          defaultValue={f.value ?? ''}
          required={!f.optional}
          rows={7}
          maxLength={8000}
        />
      ) : f.opts ? (
        <select {...common}>
          <option value="">Sélectionner</option>
          {f.opts.map((x) => {
            const [key, val] = typeof x === 'string' ? [x, label(x)] : x
            return (
              <option value={key} key={key}>
                {val}
              </option>
            )
          })}
        </select>
      ) : (
        <input
          {...common}
          type={f.type || 'text'}
          min={f.type === 'number' ? 0 : undefined}
          max={f.max}
          maxLength={f.type ? undefined : 140}
          step={f.type === 'number' ? '0.01' : undefined}
        />
      )}
    </label>
  )
}
export default function Dialogs({ dialog }: { dialog: Dialog }) {
  const { kind: k, id, entity, row: r } = dialog
  const {
    failure,
    close,
    open,
    save,
    data,
    project,
    rows,
    role,
    busy,
    preview,
    page,
    hidden,
    setHidden,
    send,
    run,
  } = useApp()
  const [report, setReport] = useState<{
    project: string
    tf: string
    count: number
    area: string
    total: string
    sha256: string
    mix: { Appartement: number; Commerce: number; Parking: number }
    confirmation: string
  }>()
  const [inspecting, setInspecting] = useState(false)
  // Clé d'idempotence d'import : générée une fois par contrôle confirmé,
  // réutilisée telle quelle en relance (en-tête client, audit 1.14.0).
  const importKey = useRef('')
  const [simulation, setSimulation] = useState<ImportSimulation>()
  const [issue, setIssue] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const [hide, changeHide] = useState(hidden),
    [fieldType, setFieldType] = useState('TEXT')
  const a = r?.a,
    deal = r?.d
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const p = data.projects.find((x) => x.id === id),
    n = data.notaries.find((x) => x.id === id),
    u = data.team.find((x) => x.id === id),
    f = data.fields.find((x) => x.id === id)
  const m = data.mortgages.find((x) => x.unit_id === r?.u.id && !x.released_at)
  const opt = data.options.find((x) => x.id === id)
  const entry = data.waitlist.find((x) => x.id === id)
  const rules = data.settings
  const vefaProfile = data.vefaProfiles.find((x) => x.id === id)
  const compliance =
    data.compliance.find((x) => x.project_id === id) ||
    data.compliance.find((x) => x.project_id === r?.p.id)
  const milestone = data.milestones.find((x) => x.id === id)
  const installment = data.installments.find((x) => x.id === id)
  const prenotation = data.prenotations.find((x) => x.deal_id === deal?.id)
  const cheque = data.cheques.find((x) => x.id === id)
  const remittance = data.remittances.find((x) => x.id === id)
  const eligibleCheques = data.cheques.filter((c) => ['IN_PORTFOLIO', 'UNPAID'].includes(c.status))
  const titleRow = data.titles.find((x) => x.unit_id === r?.u.id)
  const clientRow = data.clients.find((c) => c.id === (id || deal?.client_id))
  const templateRow = data.documentTemplates.find((x) => x.id === id)
  const portalRequestRow = data.portalRequests.find((x) => x.id === id)
  const generatedRow = data.generatedDocuments.find((x) => x.id === id)
  const [resultText, setResultText] = useState('')
  const [resultTitle, setResultTitle] = useState('')
  const [working, setWorking] = useState(false)
  const defs = data.fields.filter((s) => !s.is_archived && s.entity_type === entity)
  const previous = (entity === 'units' ? r?.u : entity === 'deals' ? deal : a)?.custom_data
  const cols = k === 'columns' ? columns(data, page as Grid) : []
  const projects: Choice[] = data.projects.filter((p) => !p.archived_at).map((p) => [p.id, p.name])
  const projectInput: Spec = {
    key: k === 'import' ? 'project' : 'project_id',
    title: 'Projet',
    opts: projects,
    value: project || projects[0]?.[0],
  }
  const status: Choice[] = [
    ['yes', 'Oui'],
    ['no', 'Non'],
  ]
  const list: Spec[] = []
  const add = (key: string, title: string, value?: Spec['value'], optional = false, type?: string) =>
    list.push({ key, title, value, optional, type })
  const date = (key: string, title: string, value?: string | null, optional = true) =>
    list.push({ key, title, type: 'date', value, optional, max: today() })
  const number = (key: string, title: string, value?: Spec['value']) =>
    add(key, title, value, false, 'number')
  const select = (key: string, title: string, opts: Choice[], value?: Spec['value']) =>
    list.push({ key, title, opts, value })
  let note = ''
  switch (k) {
    case 'project':
      add('name', 'Nom du programme', p?.name)
      add('city', 'Ville', p?.city)
      add('tf_mere', 'Titre foncier mère', p?.tf_mere)
      break
    case 'notary':
      add('name', 'Étude / notaire', n?.name)
      add('city', 'Ville', n?.city)
      add('phone', 'Téléphone', n?.phone, true)
      add('email', 'E-mail', n?.email, true, 'email')
      break
    case 'approveDevice':
      add('label', 'Nom de l’appareil')
      add('code', 'Code transmis par l’utilisateur')
      note =
        'Confirmez l’identité de ' +
        u?.name +
        ' (' +
        u?.email +
        ') par un canal connu avant de valider. Cet appareil sera autorisé pour 90 jours.'
      break
    case 'revokeDevice':
      note =
        'Le navigateur « ' +
        data.devices.find((d) => d.id === id)?.label +
        ' » perdra son accès à cette société dès la prochaine requête. Une nouvelle validation sera nécessaire.'
      break
    case 'user':
      add('name', 'Nom complet', u?.name)
      add('email', 'Adresse e-mail', u?.email, false, 'email')
      list[1].disabled = !!u
      select('role', 'Rôle', [...roles], u?.role || 'COMMERCIAL')
      select('is_active', 'Accès actif', status, u?.is_active === false ? 'no' : 'yes')
      note = 'Les droits sont relus à chaque requête. Une adresse existante met à jour son compte.'
      break
    case 'unit':
      list.push(projectInput)
      add('lot_code', 'Code du lot')
      select('kind', 'Type de bien', [...kinds], kinds[0])
      add('tf_individuel', 'Titre individuel', '', data.accessMode !== 'device')
      number('area', 'Surface (m²)')
      number('base_price', 'Prix de base TTC (DH)')
      break
    case 'deal':
      select(
        'unit_id',
        'Lot disponible',
        rows.units
          .filter((q) => stat(q.u) === 'AVAILABLE')
          .map((q) => [q.u.id, q.u.lot_code + ' · ' + q.p.name]),
        r?.u.id,
      )
      add('client', 'Nom de l’acquéreur')
      add('phone', 'Téléphone', '', true)
      add('email', 'E-mail acquéreur', '', true, 'email')
      select(
        'notary_id',
        'Notaire',
        data.notaries.filter((n) => !n.archived_at).map((n) => [n.id, n.name + ' · ' + n.city]),
      )
      number('agreed_price', 'Prix convenu TTC (DH)', r?.u.base_price)
      add('compromis_deadline', 'Échéance du compromis', '', true, 'date')
      if (can(role, 'JURIDIQUE')) date('sent_at', 'Premier envoi au notaire')
      note =
        'Le brouillon bloque immédiatement la réservation du lot. Renseignez la date d’envoi uniquement si le compromis est déjà transmis.'
      break
    case 'act':
      date('sent_at', 'Date d’envoi · ' + label(entity!), today(), false)
      if (entity === 'RESILIATION') {
        add('cancellation_reason', 'Motif')
        number('penalty_retained', 'Indemnité retenue (DH)', 0)
        note =
          'La demande remplace l’acte en cours. Les documents antérieurs restent consultables. Le lot sera libéré après validation de la DAF ou de l’administrateur.'
      }
      break
    case 'tracking':
      add('ref_number', 'Référence de l’acte', a?.ref_number, true)
      date('signed_at', 'Date de signature', a?.signed_at)
      date('registered_at', 'Enregistrement DGI', a?.registered_at)
      date('received_at', 'Réception de la pièce', a?.received_at)
      add('dgi_receipt_number', 'Numéro de reçu DGI', a?.dgi_receipt_number, true)
      add('ancfcc_requisition_no', 'Réquisition ANCFCC', a?.ancfcc_requisition_no, true)
      break
    case 'remind':
      date('reminded_at', 'Relance effectuée le', today(), false)
      note =
        'Cette date devient le point de départ du nouveau délai de 30 jours. L’envoi initial reste enregistré. Aucun courriel ne sera envoyé.'
      break
    case 'validate':
      note =
        'Confirmer la validation de « ' +
        label(a!.act_type) +
        ' » pour le lot ' +
        r!.u.lot_code +
        ' ? La pièce et les références deviendront définitives. Nouveau statut du lot · ' +
        label(
          (
            {
              COMPROMIS: 'COMPROMIS',
              ACTE_VENTE: 'SOLD',
              EXPEDITION: 'CLOSED',
              RESILIATION: 'AVAILABLE',
            } as Record<string, string>
          )[a!.act_type],
        )
      break
    case 'payment':
      select(
        'deal_id',
        'Dossier',
        rows.finance
          .filter((q) => q.balance > 0 && q.d?.status !== 'CANCELLED')
          .map((q) => [q.d!.id, q.u.lot_code + ' · ' + q.client + ' · ' + money(q.balance)]),
        deal?.id,
      )
      date('paid_at', 'Date du versement', today(), false)
      number('amount', 'Montant TTC (DH)')
      number('vat_rate', 'Taux de TVA applicable (%)')
      select('method', 'Mode de paiement', ['Virement', 'Chèque', 'Espèces', 'Crédit', 'Autre'])
      add('reference', 'Référence bancaire / pièce')
      select('is_escrow', 'Situation des fonds', [
        ['yes', 'En séquestre chez le notaire'],
        ['no', 'Encaissés par la société'],
      ])
      note = 'La TVA est extraite du montant TTC au taux saisi. Le séquestre est présenté séparément.'
      break
    case 'release':
      date('released_at', 'Date du crédit bancaire', today(), false)
      add(
        'reason',
        deal?.status === 'CANCELLED' && rules.escrow_release_reason_required
          ? 'Motif du déblocage après résiliation'
          : 'Motif (tracé au journal)',
        '',
        !(deal?.status === 'CANCELLED' && rules.escrow_release_reason_required),
      )
      note =
        deal?.status === 'CANCELLED'
          ? ESCROW_NOTICE
          : 'Le paiement passera du séquestre aux fonds encaissés, avec motif et auteur tracés au journal d’audit. Cette opération est définitive.'
      break
    case 'cancelResiliation':
      add('reason', 'Motif de l’annulation')
      note = RESILIATION_NOTICE
      break
    case 'totpEnroll':
      note =
        'Un secret à usage unique va être généré et affiché une seule fois : saisissez-le (ou le lien otpauth) dans votre application d’authentification, puis confirmez avec le code à 6 chiffres. Le secret est chiffré côté serveur et ne sera plus jamais affiché. L’activation vaut pour cette société ; répétez l’enrôlement dans chaque société où vous voulez le second facteur.'
      break
    case 'totpConfirm':
      add('code', 'Code à 6 chiffres de l’application')
      note = 'Après confirmation, ce code sera exigé à chaque connexion à cette société.'
      break
    case 'totpDisable':
      add('code', 'Code à 6 chiffres actuel')
      add('reason', 'Motif de la désactivation')
      note = 'La désactivation est tracée au journal d’audit. Vous pourrez vous ré-enrôler ensuite.'
      break
    case 'totpReset':
      add('reason', 'Motif de la réinitialisation')
      note =
        'Repli administrateur (téléphone perdu, application supprimée) : le second facteur de ' +
        (u?.name || 'cet utilisateur') +
        ' sera effacé et tracé au journal d’audit. Il devra se ré-enrôler depuis ses paramètres.'
      break
    case 'mortgage':
      add('bank', 'Banque', m?.bank)
      add('reference', 'Référence de l’hypothèque', m?.reference)
      date('requested_at', 'Demande de mainlevée', m?.requested_at)
      date('released_at', 'Réception de la mainlevée', m?.released_at)
      break
    case 'field':
      add('label', 'Libellé', f?.label)
      number('sort_order', 'Ordre d’affichage', f?.sort_order ?? data.fields.length + 1)
      if (f) select('is_archived', 'Colonne archivée', status, f.is_archived ? 'yes' : 'no')
      else {
        select('entity_type', 'Table concernée', [...scopes], 'units')
        select('field_type', 'Type de données', [...types], fieldType)
        if (fieldType === 'SELECT') add('options', 'Options séparées par une virgule')
      }
      break
    case 'custom':
      for (const def of defs) {
        const v = previous?.[def.field_key],
          t = def.field_type
        list.push({
          key: def.field_key,
          title: def.label,
          optional: true,
          type: t === 'DATE' ? 'date' : t === 'NUMBER' ? 'number' : 'text',
          opts: t === 'SELECT' ? def.options : t === 'BOOLEAN' ? status : undefined,
          value: typeof v === 'boolean' ? (v ? 'yes' : 'no') : v,
        })
      }
      break
    case 'correctUnit':
      number('area', 'Surface corrigée (m²)', r?.u.area)
      number('base_price', 'Prix de base corrigé TTC (DH)', r?.u.base_price)
      add('reason', 'Motif de la correction')
      note =
        'Correction tracée dans le journal d’audit avec les anciennes valeurs. Lot non disponible : DAF ou administrateur uniquement.'
      break
    case 'correctDeal':
      add('client', 'Nom de l’acquéreur', r?.client)
      add('phone', 'Téléphone', data.clients.find((c) => c.id === deal?.client_id)?.phone, true)
      add('email', 'E-mail acquéreur', data.clients.find((c) => c.id === deal?.client_id)?.email, true, 'email')
      number('agreed_price', 'Prix convenu corrigé TTC (DH)', deal?.agreed_price)
      add('reason', 'Motif de la correction')
      note =
        'Réservé à la DAF ou à l’administrateur. Le prix corrigé ne peut pas être inférieur aux paiements déjà enregistrés.'
      break
    case 'correctPayment': {
      const m = data.payments.find((x) => x.id === id)
      number('amount', 'Montant corrigé TTC (DH)', m?.amount)
      add('reason', 'Motif de la correction')
      note =
        'La TVA est recalculée automatiquement. Paiement déjà encaissé : DAF ou administrateur uniquement.'
      break
    }
    case 'archive':
      select(
        'archived',
        'État',
        [
          ['yes', 'Archivé'],
          ['no', 'Actif'],
        ],
        (entity === 'project' ? p?.archived_at : entity === 'notary' ? n?.archived_at : null)
          ? 'yes'
          : 'no',
      )
      add('reason', 'Motif')
      note =
        'L’archivage masque l’élément des listes de saisie et conserve tout l’historique. Refusé si des dossiers sont en cours.'
      break
    case 'option':
      add('client', 'Nom de l’acquéreur')
      add('phone', 'Téléphone', '', true)
      add('email', 'E-mail acquéreur', '', true, 'email')
      number('agreed_price', 'Prix convenu TTC (DH)', r?.u.base_price)
      number('deposit_amount', 'Dépôt / acompte prévu (DH)', 0)
      number('duration_days', 'Durée de l’option (jours)', rules.option_days)
      note =
        'L’option bloque le lot jusqu’à son expiration automatique (maximum paramétré : ' +
        rules.option_max_days +
        ' jours). À l’expiration, le lot est proposé au premier candidat en liste d’attente.'
      break
    case 'cancelOption':
      add('reason', 'Motif de l’annulation')
      note = 'Le lot sera immédiatement proposé au premier candidat en liste d’attente, s’il y en a un.'
      break
    case 'extendOption':
      number('duration_days', 'Prolongation (jours)', rules.option_days)
      add('reason', 'Motif de la prolongation')
      note =
        'Durée totale maximale paramétrée : ' +
        rules.option_max_days +
        ' jours depuis la pose de l’option.'
      break
    case 'convertOption':
      select(
        'notary_id',
        'Notaire',
        data.notaries.filter((n) => !n.archived_at).map((n) => [n.id, n.name + ' · ' + n.city]),
      )
      number('agreed_price', 'Prix convenu TTC (DH)', opt?.agreed_price)
      add('compromis_deadline', 'Échéance du compromis', '', true, 'date')
      if (can(role, 'JURIDIQUE')) date('sent_at', 'Premier envoi au notaire')
      note =
        'Le dossier reprend l’acquéreur de l’option (' +
        (opt?.client_name || '') +
        '). L’option sera marquée convertie.'
      break
    case 'waitlist':
      add('client', 'Nom de l’acquéreur')
      add('phone', 'Téléphone', '', true)
      add('email', 'E-mail acquéreur', '', true, 'email')
      add('agreed_price', 'Prix envisagé TTC (DH)', '', true, 'number')
      add('note', 'Note', '', true)
      note =
        'Inscription par ordre d’arrivée. Quand le lot se libère, il est proposé au premier candidat pendant ' +
        rules.waitlist_offer_days +
        ' jour(s) ; sans acceptation, la proposition passe au suivant.'
      break
    case 'waitlistDecision':
      select(
        'decision',
        'Décision',
        [
          ['ACCEPT', 'Accepter : poser une option'],
          ['DECLINE', 'Refuser la proposition'],
          ['CANCEL', 'Retirer de la liste'],
        ],
        entity || 'ACCEPT',
      )
      number('duration_days', 'Durée de l’option si acceptation (jours)', rules.option_days)
      add('reason', 'Motif (refus / retrait)', '', true)
      note =
        'Acceptation possible uniquement pendant la fenêtre de proposition. Un refus propose immédiatement le lot au candidat suivant.'
      break
    case 'businessSettings':
      number('option_days', 'Durée d’option par défaut (jours)', rules.option_days)
      number('option_max_days', 'Durée d’option maximale (jours)', rules.option_max_days)
      number(
        'waitlist_offer_days',
        'Fenêtre de proposition liste d’attente (jours)',
        rules.waitlist_offer_days,
      )
      number('notary_reminder_days', 'Seuil de relance notaire (jours)', rules.notary_reminder_days)
      number(
        'cheque_due_alert_days',
        'Alerte échéance chèque (jours avant)',
        rules.cheque_due_alert_days,
      )
      number(
        'remittance_settlement_days',
        'Alerte remise sans sort bancaire (jours)',
        rules.remittance_settlement_days,
      )
      number('recovery_alert_days', 'Alerte reste échu à recouvrer (jours)', rules.recovery_alert_days)
      number('portal_access_days', 'Durée d’accès portail acquéreur (jours)', rules.portal_access_days)
      number('title_alert_days', 'Alerte TF / mainlevée (jours)', rules.title_alert_days)
      add('privacy_notice_version', 'Version de la notice loi 09-08', rules.privacy_notice_version)
      number(
        'resiliation_undo_days',
        'Fenêtre d’annulation d’une résiliation validée (jours, 0 = interdite)',
        rules.resiliation_undo_days,
      )
      select(
        'escrow_release_after_cancel',
        'Déblocage du séquestre après résiliation',
        status,
        rules.escrow_release_after_cancel ? 'yes' : 'no',
      )
      select(
        'escrow_release_reason_required',
        'Motif obligatoire pour ce déblocage',
        status,
        rules.escrow_release_reason_required ? 'yes' : 'no',
      )
      number('alert_horizon_days', "Centre d'alertes : horizon appels de fonds (jours)", rules.alert_horizon_days)
      number('option_alert_days', "Centre d'alertes : option expirante (jours avant)", rules.option_alert_days)
      add('accounting_export_label', 'Libellé des exports comptables', rules.accounting_export_label)
      select('orphan_cleanup_enabled', 'Nettoyage des orphelins encadré (admin)', status, rules.orphan_cleanup_enabled ? 'yes' : 'no')
      add('notary_reminder_subject', 'Objet du modèle de relance', rules.notary_reminder_subject)
      list.push({
        key: 'notary_reminder_template',
        title: 'Modèle de relance notaire',
        type: 'textarea',
        value: rules.notary_reminder_template,
      })
      note =
        'Variables du modèle : {notaire}, {lot}, {projet}, {acte}, {acquereur}, {envoi}, {jours}. Ces durées sont vos règles commerciales, modifiables à tout moment ; elles ne remplacent pas les délais convenus avec les acquéreurs et les études. ' +
        ESCROW_NOTICE
      break
    case 'prepareNotaryReminders':
    case 'prepareNotaryReminder':
      note =
        'Les relances dues (attente supérieure à ' +
        rules.notary_reminder_days +
        ' jours) seront préparées et journalisées avec le modèle paramétré. Aucun e-mail ni message ne sera envoyé : aucun fournisseur d’envoi n’est intégré à ce stade. Vous pourrez relire chaque texte préparé avant tout envoi manuel.'
      break
    case 'discardNotification':
      add('reason', 'Motif de l’abandon')
      note =
        'La relance préparée restera au journal avec ce motif. Une nouvelle préparation redeviendra possible pour ce cycle.'
      break

    case 'vefaProfile': {
      select(
        'project_id',
        'Périmètre',
        [['tenant', 'Société — tous programmes'], ...projects],
        vefaProfile?.project_id || 'tenant',
      )
      add('name', 'Nom du profil', vefaProfile?.name)
      number(
        'prenotation_threshold_pct',
        'Seuil de prénotation (% payé)',
        vefaProfile?.prenotation_threshold_pct ?? 50,
      )
      number(
        'permit_alert_days',
        'Alerte permis avant expiration (jours)',
        vefaProfile?.permit_alert_days ?? 30,
      )
      number(
        'guarantee_alert_days',
        'Alerte garantie avant expiration (jours)',
        vefaProfile?.guarantee_alert_days ?? 30,
      )
      number(
        'fund_call_due_days',
        'Délai de paiement des appels de fonds (jours)',
        vefaProfile?.fund_call_due_days ?? 15,
      )
      select('activate', 'Activer ce profil', status, vefaProfile?.status === 'DRAFT' ? 'no' : 'yes')
      list.push({
        key: 'lines',
        title: 'Lignes — une par ligne : Libellé | % | signature/jalon/livraison/manuel',
        type: 'textarea',
        value: vefaProfile
          ? data.vefaProfileLines
              .filter((l) => l.profile_id === vefaProfile.id)
              .map(
                (l) =>
                  l.label +
                  ' | ' +
                  Number(l.percent).toLocaleString('fr-FR') +
                  ' | ' +
                  (
                    {
                      SIGNING: 'signature',
                      MILESTONE: 'jalon',
                      DELIVERY: 'livraison',
                      MANUAL: 'manuel',
                    } as Record<string, string>
                  )[l.trigger_type] +
                  ' | ' +
                  l.milestone_key,
              )
              .join('\n')
          : '',
      })
      add('notes', 'Notes', vefaProfile?.notes, true)
      note =
        VEFA_NOTICE +
        ' Les pourcentages doivent totaliser 100 %. Aucun pourcentage n’est pré-rempli : saisissez ceux de vos contrats, validés par votre notaire. Exemple de format : « Fondations achevées | 20 | jalon ». La clé de jalon (4e colonne, facultative) relie la ligne au jalon chantier du programme.'
      break
    }
    case 'archiveVefaProfile':
      add('reason', 'Motif de l’archivage')
      note =
        'Le profil archivé ne génère plus d’échéancier. Les échéanciers et appels déjà générés conservent leurs lignes et restent consultables.'
      break
    case 'projectCompliance':
      select('project_id', 'Programme', projects, id || r?.p.id)
      add('permit_number', 'N° de permis de construire', compliance?.permit_number, true)
      add('permit_issued_at', 'Permis délivré le', compliance?.permit_issued_at, true, 'date')
      add('permit_expires_at', 'Permis expire le', compliance?.permit_expires_at, true, 'date')
      add('guarantee_kind', 'Type de garantie d’achèvement', compliance?.guarantee_kind, true)
      add('guarantee_issuer', 'Émetteur (banque / assureur)', compliance?.guarantee_issuer, true)
      add('guarantee_reference', 'Référence de la garantie', compliance?.guarantee_reference, true)
      add('guarantee_amount', 'Montant garanti (DH)', compliance?.guarantee_amount, true, 'number')
      add('guarantee_issued_at', 'Garantie émise le', compliance?.guarantee_issued_at, true, 'date')
      add('guarantee_expires_at', 'Garantie expire le', compliance?.guarantee_expires_at, true, 'date')
      add('notes', 'Notes', compliance?.notes, true)
      note =
        'Garde-fous en alerte uniquement : un permis ou une garantie manquant, expiré ou proche de l’expiration est signalé dans le cockpit et la fiche, sans bloquer la vente. ' +
        VEFA_NOTICE
      break
    case 'constructionMilestone':
      select('project_id', 'Programme', projects, milestone?.project_id || id)
      add('label', 'Libellé du jalon', milestone?.label)
      add('milestone_key', 'Clé de jalon (relie aux lignes VEFA)', milestone?.milestone_key, true)
      number('sort_order', 'Ordre', milestone?.sort_order ?? 1)
      add('planned_at', 'Date prévue', milestone?.planned_at, true, 'date')
      note =
        'La clé doit correspondre à celle des lignes du profil VEFA pour déclencher les appels de fonds quand le jalon est constaté atteint. Sans clé saisie, elle est déduite du libellé.'
      break
    case 'reachMilestone':
      date('reached_at', 'Jalon atteint le', today(), false)
      add('evidence_note', 'Note de constat (PV, attestation…)', '', true)
      add('photo_url', 'Photo d’avancement (URL HTTPS, portail)', '', true)
      note =
        'Le constat émet immédiatement les appels de fonds des échéances de ce jalon pour les dossiers en cours du programme (montant restant non couvert, délai paramétré du profil). Aucun envoi externe : les appels sont journalisés avec leur référence.'
      break
    case 'cancelMilestone':
      add('reason', 'Motif de l’annulation')
      note = 'Un jalon annulé ne déclenche aucun appel. Vous pourrez en recréer un avec la même clé.'
      break
    case 'generateSchedule':
      note =
        'L’échéancier est généré depuis le profil VEFA actif du programme, sinon de la société, sur le prix convenu du dossier. Régénération possible tant qu’aucun appel n’est émis ; ensuite, annulez d’abord l’appel. ' +
        VEFA_NOTICE
      break
    case 'issueFundCall':
      note =
        'Appel de fonds « ' +
        (installment?.label || '') +
        ' » : ' +
        money(installment?.remaining_amount || 0) +
        ' restant non couvert par les paiements imputés. Référence générée, échéance selon le délai paramétré du profil. Journal interne uniquement, aucun envoi externe.'
      break
    case 'cancelFundCall':
      add('reason', 'Motif de l’annulation')
      note =
        'L’échéance repasse en « prévu » et pourra être appelée à nouveau. L’appel annulé reste au journal.'
      break
    case 'prenotation':
      select(
        'status',
        'État de la prénotation',
        [
          ['TO_REQUEST', 'À demander'],
          ['REQUESTED', 'Demandée au notaire'],
          ['REGISTERED', 'Inscrite'],
          ['NOT_APPLICABLE', 'Sans objet'],
        ],
        prenotation?.status || 'TO_REQUEST',
      )
      add('threshold_pct', 'Seuil (% payé, vide = profil)', prenotation?.threshold_pct, true, 'number')
      add('requested_at', 'Demandée le', prenotation?.requested_at, true, 'date')
      add('registered_at', 'Inscrite le', prenotation?.registered_at, true, 'date')
      add('reference', 'Référence (réquisition…)', prenotation?.reference, true)
      add('note', 'Note', prenotation?.note, true)
      note =
        'Alerte dès que le pourcentage payé (paiements enregistrés / prix convenu) atteint le seuil paramétré du profil — 50 % par défaut, modifiable. ' +
        VEFA_NOTICE
      break
    case 'cheque':
      select(
        'deal_id',
        'Dossier',
        rows.finance
          .filter((q) => q.d?.status !== 'CANCELLED' && q.recoveryNet > 0)
          .map((q) => [
            q.d!.id,
            q.u.lot_code + ' · ' + q.client + ' · reste net ' + money(q.recoveryNet),
          ]),
        deal?.id,
      )
      select(
        'instrument_kind',
        'Type d’instrument',
        [
          ['CHEQUE', 'Chèque'],
          ['EFFET', 'Effet de commerce'],
        ],
        'CHEQUE',
      )
      add('cheque_number', 'Numéro du chèque / effet')
      add('bank', 'Banque tirée')
      add('drawer_name', 'Tireur (si différent de l’acquéreur)', '', true)
      number('amount', 'Montant TTC (DH)')
      number('vat_rate', 'Taux de TVA à l’encaissement (%)', 0)
      date('received_at', 'Reçu le', today(), false)
      add('due_at', 'Échéance de l’instrument', today(), false, 'date')
      if (deal)
        list.push({
          key: 'installment_id',
          title: 'Échéance VEFA couverte',
          optional: true,
          opts: data.installments
            .filter((i) => i.deal_id === deal.id)
            .map(
              (i) => [i.id, i.sort_order + '. ' + i.label + ' · ' + money(i.amount)] as [string, string],
            ),
        })
      add('note', 'Note', '', true)
      note = COLLECTION_NOTICE
      break
    case 'cancelCheque':
      add('reason', 'Motif de l’annulation')
      note =
        (cheque
          ? (cheque.instrument_kind === 'EFFET' ? 'Effet ' : 'Chèque ') +
            cheque.cheque_number +
            ' · ' +
            money(cheque.amount) +
            ' · ' +
            chequeStatusLabel(cheque.status) +
            '. '
          : '') +
        'L’annulation rouvre le reste à recouvrer du dossier ; l’instrument annulé reste au journal. Un chèque remis en banque ne peut pas être annulé ici.'
      break
    case 'bankRemittance':
      add('bank', 'Banque de dépôt')
      date('deposited_at', 'Déposée le', today(), false)
      add('note', 'Note du bordereau', '', true)
      note =
        'Sélectionnez les chèques/effets en portefeuille ou impayés à remettre. Référence de bordereau générée (RB-AAAA-NNNN), total calculé au centime. Aucun envoi externe : la remise est journalisée, le sort bancaire se saisit chèque par chèque.'
      break
    case 'cancelRemittance':
      add('reason', 'Motif de l’annulation')
      note =
        (remittance
          ? 'Remise ' + remittance.reference + ' · ' + money(remittance.total_amount) + '. '
          : '') +
        'Les chèques repartent en portefeuille (ou en impayé). Impossible si un chèque a déjà reçu son sort bancaire.'
      break
    case 'chequeOutcome':
      select(
        'outcome',
        'Sort bancaire',
        [
          ['CLEARED', 'Encaissé — créer le paiement'],
          ['UNPAID', 'Impayé — créance rouverte'],
        ],
        entity || 'CLEARED',
      )
      date('date', 'Date du sort bancaire', today(), false)
      add('reason', 'Motif (obligatoire si impayé)', '', true)
      note =
        (cheque
          ? (cheque.instrument_kind === 'EFFET' ? 'Effet ' : 'Chèque ') +
            cheque.cheque_number +
            ' · ' +
            money(cheque.amount) +
            '. '
          : '') +
        'Encaissé : le paiement est créé à cette date (TVA au taux saisi à la réception) et le % payé VEFA avance. Impayé : le montant reste à recouvrer, remise à nouveau possible.'
      break

    case 'titleTracking':
      select(
        'status',
        'Étape foncière',
        ['MOTHER_ONLY', 'SPLIT_REQUESTED', 'SPLIT_REGISTERED', 'TRANSFERRED'].map(
          (x) => [x, titleStatusLabel(x)] as [string, string],
        ),
        titleRow?.status || (r?.u.tf_individuel ? 'SPLIT_REGISTERED' : 'MOTHER_ONLY'),
      )
      add('tf_individuel', 'TF individuel', titleRow?.tf_individuel || r?.u.tf_individuel, true)
      add('quote_part_numerator', 'Quote-part · numérateur (ex. 125)', titleRow?.quote_part_numerator, true, 'number')
      add('quote_part_denominator', 'Quote-part · dénominateur (ex. 10000)', titleRow?.quote_part_denominator, true, 'number')
      add('split_requested_at', 'Éclatement demandé le', titleRow?.split_requested_at, true, 'date')
      add('split_registered_at', 'Éclatement enregistré le', titleRow?.split_registered_at, true, 'date')
      add('requisition_no', 'Réquisition ANCFCC', titleRow?.requisition_no, true)
      add('conservation', 'Conservation foncière', titleRow?.conservation, true)
      add('note', 'Note', titleRow?.note, true)
      add('reason', 'Motif (correction / retour TF mère)', '', true)
      note =
        'TF mère du programme : ' + (r?.p.tf_mere || '') + '. ' + TITLE_NOTICE +
        ' La somme des quote-parts du programme ne peut pas dépasser 100 %.'
      break
    case 'titleEvent':
      select(
        'kind',
        'Événement',
        TITLE_EVENT_KINDS.map((x) => [x, titleEventLabel(x)] as [string, string]),
        entity || 'NOTE',
      )
      date('event_at', 'Date de l’événement', today(), false)
      add('reference', 'Référence (réquisition, acte…)', '', true)
      add('note', 'Note', '', true)
      note = 'Journal foncier du lot, en lecture seule après saisie. ' + TITLE_NOTICE
      break
    case 'documentTemplate':
      add('name', 'Nom du modèle', templateRow?.name)
      select(
        'kind',
        'Type de document',
        DOCUMENT_KINDS.map((x) => [x, documentKindLabel(x)] as [string, string]),
        templateRow?.kind || 'FUND_CALL',
      )
      select(
        'language',
        'Langue',
        ['FR', 'AR', 'BILINGUAL'].map((x) => [x, documentLanguageLabel(x)] as [string, string]),
        templateRow?.language || 'FR',
      )
      add('title', 'Titre (variables acceptées)', templateRow?.title)
      list.push({ key: 'body', title: 'Corps du modèle', type: 'textarea', value: templateRow?.body })
      select('is_active', 'Modèle actif', status, templateRow?.is_active === false ? 'no' : 'yes')
      note =
        DOCUMENT_NOTICE +
        ' Variables : ' +
        documentKeys.map((x) => '{' + x + '}').join(', ') +
        '. Sans modèle actif du type et de la langue choisis, le modèle intégré FR/AR est utilisé.'
      break
    case 'generateDocument':
      select(
        'kind',
        'Type de document',
        DOCUMENT_KINDS.map((x) => [x, documentKindLabel(x)] as [string, string]),
        entity || 'BALANCE_STATEMENT',
      )
      select(
        'language',
        'Langue',
        ['FR', 'AR', 'BILINGUAL'].map((x) => [x, documentLanguageLabel(x)] as [string, string]),
        'BILINGUAL',
      )
      list.push({
        key: 'template_id',
        title: 'Modèle du promoteur (vide = modèle actif ou intégré)',
        optional: true,
        opts: data.documentTemplates
          .filter((x) => x.is_active)
          .map((x) => [x.id, x.name + ' · ' + documentKindLabel(x.kind) + ' · ' + documentLanguageLabel(x.language)] as [string, string]),
      })
      select('shared_with_buyer', 'Partager au portail acquéreur', status, 'yes')
      note = DOCUMENT_NOTICE
      break
    case 'cancelGeneratedDocument':
      add('reason', 'Motif de l’annulation')
      note =
        'Document ' + (generatedRow?.reference || '') +
        ' : l’annulation le retire du portail ; le texte figé et son empreinte restent au journal.'
      break
    case 'shareGeneratedDocument':
      select('shared', 'Visible au portail acquéreur', status, entity === 'no' ? 'no' : 'yes')
      note = 'Document ' + (generatedRow?.reference || '') + ' · ' + (generatedRow?.title || '')
      break
    case 'portalAccess':
      number('duration_days', 'Durée de validité du lien (jours)', rules.portal_access_days)
      note =
        'Lien personnel pour ' + (r?.client || 'l’acquéreur') +
        ' : affiché une seule fois après création, à transmettre par votre canal habituel. Seule son empreinte est conservée ; un nouvel accès révoque l’ancien. L’acquéreur devra accepter la notice loi 09-08 (version ' +
        rules.privacy_notice_version + ') avant de voir son dossier.'
      break
    case 'revokePortalAccess':
      add('reason', 'Motif de la révocation')
      note = 'Le lien portail cessera immédiatement de fonctionner.'
      break
    case 'portalRequestReply':
      select(
        'status',
        'Traitement',
        [
          ['IN_PROGRESS', 'En traitement'],
          ['RESOLVED', 'Résolue'],
          ['CLOSED', 'Clôturée'],
        ],
        portalRequestRow?.status === 'OPEN' ? 'IN_PROGRESS' : portalRequestRow?.status,
      )
      list.push({ key: 'response', title: 'Réponse visible au portail', type: 'textarea', value: portalRequestRow?.response })
      note =
        (portalRequestRow ? portalRequestRow.subject + ' — ' + portalRequestRow.body : '') +
        ' Aucun envoi externe : la réponse est lue dans le portail.'
      break
    case 'clientContact':
      add('phone', 'Téléphone', clientRow?.phone, true)
      add('email', 'E-mail', clientRow?.email, true, 'email')
      note = 'Coordonnées de ' + (clientRow?.name || 'l’acquéreur') + '.'
      break
    case 'setClientCin':
      add('cin', 'Numéro de CIN', '', false, 'password')
      note =
        PRIVACY_NOTICE +
        ' Affichage ensuite masqué : ' + (clientRow?.cin_masked || 'aucune CIN enregistrée') + '.'
      break
    case 'clearClientCin':
      add('reason', 'Motif de l’effacement')
      note = 'La CIN chiffrée (' + (clientRow?.cin_masked || '') + ') sera définitivement effacée ; l’effacement est journalisé.'
      break
    case 'revealClientCin':
      add('reason', 'Motif de la révélation (journalisé)')
      note =
        'Révélation réservée ADMIN, DAF et JURIDIQUE, affichée une seule fois et journalisée sans la valeur. CIN masquée : ' +
        (clientRow?.cin_masked || 'aucune') + '.'
      break
    case 'recordConsent':
      select(
        'purpose',
        'Finalité',
        CONSENT_PURPOSES.map((x) => [x, consentPurposeLabel(x)] as [string, string]),
        entity || 'SALE_MANAGEMENT',
      )
      select(
        'status',
        'Consentement',
        [
          ['GRANTED', 'Accordé'],
          ['WITHDRAWN', 'Retiré'],
        ],
        'GRANTED',
      )
      add('note', 'Note (canal, pièce…)', '', true)
      note =
        'Consentement horodaté de ' + (clientRow?.name || 'l’acquéreur') +
        ', notice version ' + rules.privacy_notice_version + '. Le dernier événement par finalité fait foi.'
      break
    case 'exportClientData':
      note =
        'Export JSON des données de ' + (clientRow?.name || 'l’acquéreur') +
        ' (dossiers, consentements, demandes, documents ; CIN masquée uniquement). L’export est journalisé.'
      break
    case 'anonymizeClient':
      add('reason', 'Motif (demande de l’acquéreur, fin de conservation…)')
      select('confirm', 'Je confirme l’anonymisation définitive', status, 'no')
      note =
        'Réservé à l’administrateur. Refusé si un dossier est en cours. Nom, coordonnées et CIN sont effacés, le portail est révoqué et les consentements retirés ; les montants et actes restent pour la comptabilité.'
      break
    case 'deliverySettings': {
      const d = data.deliverySettings
      select('delivery_enabled', 'Livraison / SAV activé', status, d.delivery_enabled ? 'yes' : 'no')
      select('delivery_pv_required', 'PV obligatoire pour terminer', status, d.delivery_pv_required ? 'yes' : 'no')
      number('sav_default_due_days', 'Délai SAV par défaut (jours)', d.sav_default_due_days)
      note = 'Paramètres société sous votre responsabilité. Les modèles d’étapes par défaut restent modifiables par checklist.'
      break
    }
    case 'checklistCreate':
      select('kind', 'Type', [['DOSSIER','Checklist dossier'],['LIVRAISON','Checklist livraison']], entity || 'DOSSIER')
      add('title', 'Titre', '', true)
      add('due_at', 'Échéance', '', true, 'date')
      note = 'Les étapes du modèle société sont reprises. Une seule checklist active par type et par dossier.'
      break
    case 'checklistItemAdd':
      add('label', 'Point à vérifier')
      select('required', 'Obligatoire', status, 'yes')
      add('due_at', 'Échéance', '', true, 'date')
      break
    case 'checklistItemUpdate':
      select('status', 'Statut', [['PENDING','À faire'],['DONE','Fait'],['NOT_APPLICABLE','Sans objet'],['BLOCKED','Bloqué / réserve']], entity || 'DONE')
      add('body', 'Description / réserve', '', true, 'textarea')
      note = 'Un point bloqué doit être décrit. Conflit de version = recharger avant de modifier.'
      break
    case 'checklistTransition':
      select('status', 'Nouveau statut', [['OPEN','Ouverte'],['IN_PROGRESS','En cours'],['COMPLETED','Terminée'],['CANCELLED','Annulée']], entity || 'IN_PROGRESS')
      add('cancel_reason', 'Motif si annulation', '', true)
      break
    case 'checklistPv':
      add('pv_reference', 'Référence du PV')
      add('pv_signed_at', 'Date du PV', today(), false, 'date')
      note = 'Empreinte SHA-256 calculée sur le contenu canonique et l’état des étapes. Elle trace le contenu enregistré, sans valoir signature juridique.'
      break
    case 'savCreate':
      add('title', 'Titre du cas')
      add('body', 'Description', '', false, 'textarea')
      select('priority', 'Priorité', [['LOW','Basse'],['NORMAL','Normale'],['HIGH','Haute']], 'NORMAL')
      add('due_at', 'Échéance', '', true, 'date')
      note = 'Cas interne rattaché au dossier. Aucun envoi externe.'
      break
    case 'savTransition':
      select('status', 'Nouveau statut', [['OPEN','Ouvert'],['IN_PROGRESS','En cours'],['RESOLVED','Résolu'],['CLOSED','Clôturé'],['CANCELLED','Annulé']], entity || 'IN_PROGRESS')
      add('cancel_reason', 'Motif si annulation', '', true)
      break
    case 'commercialFlags': {
      const f = data.commercial.flags
      select('agency_allocations', 'Allocations agences & commissions', status, f.agency_allocations ? 'yes' : 'no')
      select('launch_eoi', 'File de lancement EOI', status, f.launch_eoi ? 'yes' : 'no')
      select('public_showcase', 'Vitrine publique des lots', status, f.public_showcase ? 'yes' : 'no')
      add('public_showcase_slug', 'Adresse publique vitrine (slug, ex. mon-programme)', f.public_showcase_slug || '', true)
      select('whatsapp_drafts', 'Brouillons WhatsApp consentis', status, f.whatsapp_drafts ? 'yes' : 'no')
      note = COMMERCIAL_NOTICE + ' Tout est fermé par défaut ; activer la vitrine exige un slug et ne publie aucun lot (opt-in par lot ensuite).'
      break
    }
    case 'agencyCreate':
      add('name', 'Nom de l’agence')
      add('contact_name', 'Contact', '', true)
      add('email', 'E-mail', '', true, 'email')
      add('phone', 'Téléphone', '', true)
      note = ALLOCATION_NOTICE
      break
    case 'agencyArchive':
      note = 'L’agence archivée ne reçoit plus d’allocation ni d’attribution. Allocations et commissions existantes restent tracées.'
      break
    case 'allocationCreate':
      select('agency_id', 'Agence', data.commercial.agencies.filter((a) => a.status === 'ACTIVE').map((a) => [a.id, a.name] as [string, string]))
      if (!r) select('unit_id', 'Lot', data.units.map((u) => [u.id, u.lot_code] as [string, string]))
      add('starts_at', 'Début', today(), true, 'date')
      add('expires_at', 'Expiration', '', false, 'date')
      add('body', 'Note', '', true, 'textarea')
      note = ALLOCATION_NOTICE
      break
    case 'allocationCancel':
      add('cancel_reason', 'Motif d’annulation')
      break
    case 'attributionCreate':
      select('agency_id', 'Agence', data.commercial.agencies.filter((a) => a.status === 'ACTIVE').map((a) => [a.id, a.name] as [string, string]))
      number('commission_rate_pct', 'Taux de commission (%) — figé ensuite')
      note = 'Attribution unique par dossier : taux et base (prix convenu) figés à la création. Commission acquise seulement sur encaissé débloqué.'
      break
    case 'settlementCreate':
      number('amount', 'Montant réglé (DH)')
      date('paid_at', 'Date du règlement', today(), false)
      add('reference', 'Référence (virement, pièce…)')
      add('body', 'Note', '', true, 'textarea')
      note = 'Règlement append-only, plafonné à la commission acquise sur encaissé débloqué. Aucune modification ni suppression ensuite.'
      break
    case 'campaignCreate':
      add('name', 'Nom de la campagne')
      select('project_id', 'Programme (facultatif)', [['', 'Tous / aucun'], ...projects])
      add('body', 'Note', '', true, 'textarea')
      note = EOI_NOTICE
      break
    case 'campaignTransition':
      select('status', 'Nouveau statut', [['OPEN', 'Ouverte'], ['CLOSED', 'Clôturée'], ['CANCELLED', 'Annulée']], entity || 'OPEN')
      break
    case 'eoiCreate':
      select('campaign_id', 'Campagne ouverte', data.commercial.campaigns.filter((c) => c.status === 'OPEN').map((c) => [c.id, c.name] as [string, string]), id)
      add('full_name', 'Nom du prospect')
      add('phone', 'Téléphone', '', true)
      add('email', 'E-mail', '', true, 'email')
      add('body', 'Note', '', true, 'textarea')
      note = EOI_NOTICE + ' Téléphone ou e-mail requis (anti-doublon).'
      break
    case 'eoiTransition':
      select('status', 'Nouveau statut', [['CONTACTED', 'Contacté'], ['WITHDRAWN', 'Retiré'], ['CLOSED', 'Clôturé']], entity || 'CONTACTED')
      break
    case 'showcaseUnit': {
      const current = data.commercial.showcaseUnits.find((x) => x.unit_id === (r?.u.id || id))
      select('is_published', 'Lot publié en vitrine', status, current?.is_published ? 'yes' : 'no')
      select('publish_price', 'Prix publié aussi', status, current?.publish_price ? 'yes' : 'no')
      add('public_label', 'Libellé public (facultatif)', current?.public_label || '', true)
      note = SHOWCASE_NOTICE
      break
    }
    case 'whatsappDraftCreate':
      add('body', 'Texte du brouillon', '', false, 'textarea')
      note = WHATSAPP_NOTICE + ' Consentement WHATSAPP accordé requis pour cet acquéreur.'
      break
    case 'whatsappDraftDiscard':
      add('discard_reason', 'Motif d’abandon')
      note = 'Le brouillon abandonné reste tracé, jamais envoyé.'
      break
    case 'import':
      list.push(projectInput)
      note =
        'CSV ou première feuille XLSX · 2 000 lots, 5 Mo maximum. Excluez les ventes et compromis. ' +
        (data.accessMode === 'device'
          ? 'Chaque ligne doit indiquer le TF mère du projet, le titre individuel, un prix positif et le statut Disponible.'
          : 'Importez uniquement des lots disponibles avec titre individuel et prix positif.')
      break
    case 'upload':
      note =
        'Une seule pièce PDF par acte, 10 Mo maximum. Son empreinte sera vérifiée avant le rattachement définitif.'
      break
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const v = Object.fromEntries(Array.from(form, ([key, x]) => [key, String(x)])) as Record<
      string,
      string
    >
    if (k === 'columns') {
      setHidden(hide)
      if (v.name?.trim() && !preview)
        await save({ action: 'view', entity_type: page, hidden: hide, name: v.name })
      else close()
      return
    }
    if (k === 'upload') {
      const file = form.get('file') as File
      return run(async () => {
        if (file.size > 10 * 1024 * 1024 || file.size < 10) throw Error('Taille de PDF incorrecte')
        const hash = Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
        )
          .map((n) => n.toString(16).padStart(2, '0'))
          .join('')
        const result = await (await send('documents/sign', { id: a!.id, hash })).json()
        if (result.local) {
          form.set('proof', JSON.stringify(result.proof))
          await send('documents/confirm', form)
        } else {
          const direct = new FormData()
          for (const [key, val] of Object.entries(result.params)) direct.append(key, String(val))
          direct.append('file', file)
          const uploaded = await fetch(result.url, { method: 'POST', body: direct })
          if (!uploaded.ok) throw Error('Envoi Cloudinary refusé. Vérifiez la configuration du compte.')
          await send('documents/confirm', result.proof)
        }
      }, 'PDF déposé et empreinte vérifiée')
    }
    if (k === 'import') {
      if (inspecting || busy) return
      if (!simulation) {
        setIssue('')
        setInspecting(true)
        try {
          form.set('simulate', '1')
          setSimulation(await (await send('import', form)).json())
        } catch (err) {
          setIssue((err as Error).message)
        } finally {
          setInspecting(false)
        }
        return
      }
      if (!simulation.ok) {
        setSimulation(undefined)
        return
      }
      if (!report) {
        setIssue('')
        setInspecting(true)
        try {
          setReport(await (await send('import', form)).json())
        } catch (err) {
          setIssue((err as Error).message)
        } finally {
          setInspecting(false)
        }
        return
      }
      form.set('confirmation', report.confirmation)
      if (!importKey.current) importKey.current = crypto.randomUUID()
      form.set('idempotency_key', importKey.current)
      return run(async () => {
        try {
          await send('import', form)
        } catch (err) {
          // La clé est conservée : une relance du même import confirmé est
          // rejouée côté serveur sans doublon si la première a abouti.
          setReport(undefined)
          throw err
        }
      }, 'Lots importés')
    }
    const payload: Record<string, unknown> = { ...v, action: k }
    if (k === 'deliverySettings') {
      payload.delivery_enabled = v.delivery_enabled === 'yes'
      payload.delivery_pv_required = v.delivery_pv_required === 'yes'
      payload.sav_default_due_days = Number(v.sav_default_due_days)
    }
    if (k === 'checklistCreate' || k === 'savCreate') {
      payload.deal_id = deal!.id
      if (!v.due_at) delete payload.due_at
      if (!v.title && k === 'checklistCreate') delete payload.title
    }
    if (k === 'checklistItemAdd') {
      payload.checklist_id = id
      payload.required = v.required === 'yes'
      if (!v.due_at) delete payload.due_at
    }
    if (k === 'checklistItemUpdate') {
      payload.item_id = id
      payload.row_version = Number(entity?.split(':')[1] || 1)
      if (!v.body) delete payload.body
    }
    if (k === 'checklistTransition' || k === 'checklistPv') {
      payload.checklist_id = id
      payload.row_version = Number(entity?.split(':')[1] || 1)
      if (!v.cancel_reason) delete payload.cancel_reason
    }
    if (k === 'savTransition') {
      payload.sav_id = id
      payload.row_version = Number(entity?.split(':')[1] || 1)
      if (!v.cancel_reason) delete payload.cancel_reason
    }
    if (k === 'commercialFlags') {
      for (const name of ['agency_allocations', 'launch_eoi', 'public_showcase', 'whatsapp_drafts'])
        payload[name] = v[name] === 'yes'
      if (!v.public_showcase_slug) payload.public_showcase_slug = null
    }
    if (k === 'agencyArchive') { payload.agency_id = id; payload.row_version = Number(entity || 1); delete payload.id }
    if (k === 'allocationCreate') {
      if (r) payload.unit_id = r.u.id
      if (!v.starts_at) delete payload.starts_at
      if (!v.body) delete payload.body
      delete payload.id
    }
    if (k === 'allocationCancel') { payload.allocation_id = id; payload.row_version = Number(entity || 1); delete payload.id }
    if (k === 'attributionCreate') { payload.deal_id = deal!.id; delete payload.id }
    if (k === 'settlementCreate') { payload.attribution_id = id; if (!v.body) delete payload.body; delete payload.id }
    if (k === 'campaignCreate') { if (!v.project_id) delete payload.project_id; if (!v.body) delete payload.body; delete payload.id }
    if (k === 'campaignTransition') { payload.campaign_id = id; payload.row_version = Number(entity?.split(':')[1] || 1); delete payload.id }
    if (k === 'eoiCreate') { for (const n of ['phone', 'email', 'body']) if (!v[n]) delete payload[n]; delete payload.id }
    if (k === 'eoiTransition') { payload.eoi_id = id; payload.row_version = Number(entity?.split(':')[1] || 1); delete payload.id }
    if (k === 'showcaseUnit') {
      payload.unit_id = r?.u.id || id
      payload.is_published = v.is_published === 'yes'
      payload.publish_price = v.publish_price === 'yes'
      if (!v.public_label) delete payload.public_label
      delete payload.id
    }
    if (k === 'whatsappDraftCreate') {
      payload.client_id = deal?.client_id || id
      if (deal) payload.deal_id = deal.id
      delete payload.id
    }
    if (k === 'whatsappDraftDiscard') { payload.draft_id = id; payload.row_version = Number(entity || 1); delete payload.id }
    if (k === 'agencyCreate') { for (const n of ['contact_name', 'email', 'phone']) if (!v[n]) delete payload[n]; delete payload.id }
    if (id) payload.id = id
    if (k === 'field') {
      payload.sort_order = Number(v.sort_order)
      if (f) payload.action = 'editField'
      else payload.options = v.options?.split(',').map((o) => o.trim()) || []
    }
    for (const name of ['is_escrow', 'is_active', 'is_archived', 'escrow_release_after_cancel', 'escrow_release_reason_required', 'orphan_cleanup_enabled'])
      if (v[name]) payload[name] = v[name] === 'yes'
    if (k === 'approveDevice' || k === 'revokeDevice') payload.id = id
    if (k === 'unit') payload.availableConfirmed = v.availableConfirmed === 'on'
    if (k === 'user' && u) payload.email = u.email
    if (['tracking', 'remind', 'validate'].includes(k)) payload.id = a!.id
    if (k === 'correctUnit') payload.id = r!.u.id
    if (k === 'correctDeal') payload.id = deal!.id
    if (k === 'correctPayment') payload.id = id
    if (k === 'cancelResiliation' || k === 'totpReset') payload.id = id
    if (k === 'totpEnroll' || k === 'totpConfirm' || k === 'totpDisable') delete payload.id
    if (k === 'release' && !v.reason) delete payload.reason
    if (k === 'archive') {
      payload.id = id
      payload.entity = dialog.entity
      payload.archived = v.archived === 'yes'
    }
    if (k === 'act') {
      payload.act_type = entity
      payload.deal_id = deal!.id
    }
    if (k === 'mortgage') payload.unit_id = r!.u.id
    if (k === 'deal' && !v.sent_at) delete payload.sent_at
    if (k === 'convertOption' && !v.sent_at) delete payload.sent_at
    if (k === 'option' || k === 'waitlist') payload.unit_id = r!.u.id
    if (
      [
        'cancelOption',
        'extendOption',
        'convertOption',
        'waitlistDecision',
        'discardNotification',
      ].includes(k)
    )
      payload.id = id
    if (k === 'prepareNotaryReminder') payload.id = a!.id
    if (k === 'vefaProfile') {
      if (id) payload.id = id
      payload.project_id = !v.project_id || v.project_id === 'tenant' ? null : v.project_id
      payload.activate = v.activate === 'yes'
      const triggers: Record<string, string> = {
        signature: 'SIGNING',
        jalon: 'MILESTONE',
        livraison: 'DELIVERY',
        manuel: 'MANUAL',
      }
      payload.lines = (v.lines || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [labelPart, pct, trigger, key] = line.split('|').map((x) => x.trim())
          return {
            label: labelPart,
            percent: (pct || '').replace('%', '').trim(),
            trigger_type: triggers[(trigger || 'jalon').toLowerCase()] || 'MILESTONE',
            milestone_key: key || null,
          }
        })
    }
    if (
      [
        'archiveVefaProfile',
        'reachMilestone',
        'cancelMilestone',
        'issueFundCall',
        'cancelFundCall',
      ].includes(k)
    )
      payload.id = id
    if (k === 'constructionMilestone') {
      if (milestone) payload.id = id
      else delete payload.id
    }
    if (k === 'projectCompliance') delete payload.id
    if (k === 'generateSchedule' || k === 'prenotation') payload.deal_id = deal!.id
    if (['cancelCheque', 'cancelRemittance', 'chequeOutcome'].includes(k)) payload.id = id
    if (k === 'cheque' && !v.installment_id) delete payload.installment_id
    if (k === 'bankRemittance') payload.cheque_ids = form.getAll('cheque_ids').map((x) => String(x))
    if (k === 'prenotation' && !v.threshold_pct) delete payload.threshold_pct
    for (const name of [
      'prenotation_threshold_pct',
      'guarantee_alert_days',
      'permit_alert_days',
      'fund_call_due_days',
      'sort_order',
    ])
      if (v[name]) payload[name] = Number(v[name])
    if (k === 'waitlist' && !v.agreed_price) delete payload.agreed_price
    for (const name of [
      'cheque_due_alert_days',
      'remittance_settlement_days',
      'recovery_alert_days',
      'option_days',
      'option_max_days',
      'waitlist_offer_days',
      'notary_reminder_days',
      'resiliation_undo_days',
      'alert_horizon_days',
      'option_alert_days',
      'title_alert_days',
      'portal_access_days',
      'duration_days',
    ])
      if (v[name]) payload[name] = Number(v[name])
    if (k === 'custom') {
      payload.entity_type = entity
      payload.values = Object.fromEntries(
        defs.map((s) => {
          const val = v[s.field_key]
          return [
            s.field_key,
            !val
              ? null
              : s.field_type === 'NUMBER'
                ? Number(val)
                : s.field_type === 'BOOLEAN'
                  ? val === 'yes'
                  : val,
          ]
        }),
      )
    }

    if (k === 'titleTracking' || k === 'titleEvent') {
      payload.unit_id = r!.u.id
      delete payload.id
      for (const name of ['quote_part_numerator', 'quote_part_denominator'])
        payload[name] = v[name] ? Number(v[name]) : null
    }
    if (k === 'documentTemplate') {
      if (id) payload.id = id
      else delete payload.id
      payload.is_active = v.is_active === 'yes'
    }
    if (k === 'generateDocument') {
      payload.deal_id = deal!.id
      delete payload.id
      if (!v.template_id) delete payload.template_id
      payload.shared_with_buyer = v.shared_with_buyer === 'yes'
    }
    if (k === 'shareGeneratedDocument') payload.shared = v.shared === 'yes'
    if (k === 'portalAccess') {
      payload.deal_id = deal!.id
      delete payload.id
      payload.duration_days = v.duration_days ? Number(v.duration_days) : null
    }
    if (k === 'recordConsent') {
      payload.client_id = id || deal!.client_id
      delete payload.id
    }
    if (['clientContact', 'setClientCin', 'clearClientCin', 'revealClientCin', 'exportClientData', 'anonymizeClient'].includes(k))
      payload.id = id || deal!.client_id
    if (k === 'anonymizeClient') payload.confirm = v.confirm === 'yes'
    for (const name of ['portal_access_days', 'title_alert_days'])
      if (v[name]) payload[name] = Number(v[name])
    // Résultats affichés une seule fois dans la fenêtre, sans fermeture :
    // jeton portail, CIN révélée, export téléchargé, document généré.
    if (['portalAccess', 'revealClientCin', 'exportClientData', 'generateDocument', 'totpEnroll'].includes(k)) {
      if (working) return
      setWorking(true)
      setIssue('')
      try {
        const value = await (await send('actions', payload)).json()
        if (k === 'portalAccess') {
          setResultTitle('Lien portail — à transmettre maintenant, il ne sera plus affiché')
          setResultText(location.origin + value.path + '\nValable jusqu’au ' + String(value.expires_at).slice(0, 10))
        } else if (k === 'revealClientCin') {
          setResultTitle('CIN révélée — affichage unique, journalisé')
          setResultText(value.cin)
        } else if (k === 'exportClientData') {
          downloadBlob(
            new Blob([JSON.stringify(value.export_data, null, 2)], { type: 'application/json' }),
            'export-acquereur-' + value.id + '.json',
          )
          setResultTitle('Export téléchargé')
          setResultText('Export JSON des données de l’acquéreur téléchargé et journalisé.')
        } else if (k === 'totpEnroll') {
          setResultTitle('Secret TOTP — affichage unique, à saisir maintenant')
          setResultText(
            'Secret : ' + value.totp_secret + '\nLien : ' + value.totp_uri +
            '\nPuis fermez et confirmez avec le code à 6 chiffres de votre application (Paramètres → Utilisateurs → Confirmer).',
          )
        } else {
          setResultTitle(value.reference + ' · ' + value.document_title)
          setResultText(value.document_body + '\n\nSHA-256 · ' + value.sha256)
        }
      } catch (e) {
        setIssue((e as Error).message)
      } finally {
        setWorking(false)
      }
      return
    }
    await save(payload)
  }
  const detail = k === 'detail'
  return (
    <dialog
      ref={ref}
      className={detail ? 'drawer' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialogBody">
        <div className="dialogHead">
          {!detail && r && (
            <button className="iconbtn" aria-label="Retour" onClick={() => open('detail', r)}>
              <ArrowLeft />
            </button>
          )}
          <h2>{titles[k]}</h2>
          <button className="iconbtn" aria-label="Fermer" onClick={close}>
            <X />
          </button>
        </div>
        {detail && r ? (
          <Detail row={r} />
        ) : (
          <form
            onSubmit={submit}
            onChange={(e) => {
              if (k === 'import' && e.target.getAttribute('name') !== 'availableConfirmed') {
                setIssue('')
                setReport(undefined)
              }
            }}
          >
            <div className="formfields">
              {note && <p className="notice">{note}</p>}
              {list.map((spec) => (
                <Input
                  key={spec.key}
                  f={k === 'import' && inspecting ? { ...spec, disabled: true } : spec}
                  onChange={spec.key === 'field_type' ? setFieldType : undefined}
                />
              ))}
              {k === 'bankRemittance' && (
                <div className="checkgrid">
                  {eligibleCheques.map((c) => {
                    const row = rows.finance.find((q) => q.d?.id === c.deal_id)
                    return (
                      <label key={c.id}>
                        <input type="checkbox" name="cheque_ids" value={c.id} />{' '}
                        {c.instrument_kind === 'EFFET' ? 'Effet' : 'Chèque'} {c.cheque_number} ·{' '}
                        {money(c.amount)} · échéance {c.due_at.split('-').reverse().join('/')} ·{' '}
                        {row ? row.u.lot_code + ' · ' + row.client : ''} · {chequeStatusLabel(c.status)}
                      </label>
                    )
                  })}
                  {!eligibleCheques.length && (
                    <small>Aucun chèque en portefeuille ou impayé à remettre.</small>
                  )}
                </div>
              )}
              {k === 'columns' && (
                <>
                  <div className="checkgrid">
                    {cols.map((c) => (
                      <label key={c.id}>
                        <input
                          type="checkbox"
                          checked={!hide.includes(c.id)}
                          disabled={c.id === 'lot'}
                          onChange={() =>
                            changeHide(
                              hide.includes(c.id) ? hide.filter((h) => h !== c.id) : [...hide, c.id],
                            )
                          }
                        />
                        {c.title}
                      </label>
                    ))}
                  </div>
                  {!preview && (
                    <Input
                      f={{ key: 'name', title: 'Enregistrer la vue sous ce nom', optional: true }}
                    />
                  )}
                  <small>La visibilité ne modifie aucune donnée.</small>
                  {data.views
                    .filter((v) => v.entity_type === page)
                    .map((v) => (
                      <div className="listline" key={v.id}>
                        <span>{v.name}</span>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => open('archive', undefined, v.id, 'view')}
                        >
                          Archiver la vue
                        </button>
                      </div>
                    ))}
                </>
              )}
              {k === 'import' && !preview && (
                <>
                  <a className="link" href="/ORO_STOCKS_Referentiel.xlsx" download>
                    Télécharger le modèle Excel
                  </a>
                  <a
                    href={data.accessMode === 'device' ? '/modele-lots-valide.csv' : '/modele-lots.csv'}
                    className="link"
                    download
                  >
                    Télécharger le modèle CSV
                  </a>
                </>
              )}
              {['upload', 'import'].includes(k) && (
                <label className="control">
                  Fichier
                  <input
                    type="file"
                    name="file"
                    disabled={inspecting}
                    accept={k === 'import' ? '.xlsx,.csv' : 'application/pdf'}
                    required
                  />
                </label>
              )}
            </div>
            {k === 'unit' && data.accessMode === 'device' && (
              <label className="notice">
                <input type="checkbox" name="availableConfirmed" required /> J’ai vérifié le titre, le
                prix et la disponibilité du lot sur le référentiel validé.
              </label>
            )}
            {k === 'import' && issue && (
              <p role="alert" className="failure">
                {explainImportError(issue)}
                <br />
                <small>Détail technique : {issue}</small>
              </p>
            )}
            {k === 'import' && simulation && (
              <div className="notice" role="status">
                <strong>Simulation sans écriture · {simulation.ok ? 'prête au contrôle' : 'à corriger'}</strong>
                <p>{simulation.summary.valid} valide(s) · {simulation.summary.invalid} invalide(s) · {simulation.summary.duplicateLines} doublon(s) · {simulation.summary.totalPrice} DH · {simulation.summary.totalArea} m²</p>
                {simulation.errors.slice(0, 30).map((e, i) => <p key={'e'+i}>{e.message}</p>)}
                {simulation.duplicates.slice(0, 30).map((d, i) => <p key={'d'+i}>{d.message}</p>)}
                {simulation.warnings.slice(0, 10).map((w, i) => <p key={'w'+i}>{w.message}</p>)}
                <p>{simulation.ok ? 'Aucune écriture effectuée. Lancez maintenant le contrôle signé.' : 'Corrigez le fichier puis relancez la simulation.'}</p>
              </div>
            )}
            {k === 'import' && report && (
              <div className="notice" role="status">
                <strong>
                  {report.project} · TF mère {report.tf}
                </strong>
                <p>
                  {report.count} lot(s) · {report.area} m² · {report.total} DH
                </p>
                <p>
                  Appartements · {report.mix.Appartement}　Commerces · {report.mix.Commerce}　Parkings ·{' '}
                  {report.mix.Parking}
                </p>
                <details>
                  <summary>Empreinte SHA-256 du fichier</summary>
                  <code style={{ overflowWrap: 'anywhere' }}>{report.sha256}</code>
                </details>
                <p>Aucune écriture effectuée. Vérifiez le total et les titres avant de confirmer.</p>
                <label>
                  <input type="checkbox" name="availableConfirmed" required /> Je confirme la
                  disponibilité de tous les lots du fichier.
                </label>
              </div>
            )}
            {resultText && (
              <div className="notice" role="status">
                <strong>{resultTitle}</strong>
                <pre className="documentBody">{resultText}</pre>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void navigator.clipboard?.writeText(resultText)}
                >
                  Copier
                </button>
              </div>
            )}
            {failure && (
              <p className="failure" role="alert">
                {failure}
              </p>
            )}
            <div className="dialogFooter">
              <button className="btn" type="button" onClick={close}>
                Annuler
              </button>
              <button type="submit" className="btn primary" disabled={busy || inspecting || working}>
                {busy || working
                  ? 'Traitement…'
                  : k === 'approveDevice'
                    ? 'Autoriser'
                    : k === 'revokeDevice'
                      ? 'Révoquer'
                      : k === 'validate'
                        ? 'Confirmer la validation'
                        : k === 'columns'
                          ? 'Appliquer'
                          : k === 'upload'
                            ? 'Déposer et vérifier'
                            : k === 'import'
                              ? inspecting
                                ? 'Contrôle…'
                                : report
                                  ? 'Confirmer l’import'
                                  : simulation?.ok
                                    ? 'Contrôler le fichier'
                                    : simulation
                                      ? 'Relancer la simulation'
                                      : 'Simuler sans écrire'
                              : 'Enregistrer'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  )
}
