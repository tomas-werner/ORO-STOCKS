// Lot 5 documents FR/AR — modèles et rendu purs, partagés serveur et
// interface. Les documents sont générés depuis les modèles du promoteur
// (Paramètres → Documents FR/AR) ou, à défaut, depuis les modèles intégrés
// ci-dessous. Montants exacts au centime, chiffres occidentaux dans les
// deux langues pour rester lisibles et comparables. Aucun envoi externe :
// le document émis est figé, empreinté SHA-256 et partageable au portail.

export const DOCUMENT_NOTICE =
  'Document généré depuis vos modèles FR/AR, figé à l’émission avec empreinte SHA-256. Il ne remplace ni l’acte notarié ni un appel de fonds contractuel validé par votre notaire. Aucun envoi externe : partagez-le via le portail acquéreur ou remettez-le en main propre.'

export const DOCUMENT_KINDS = [
  'FUND_CALL',
  'PAYMENT_RECEIPT',
  'BALANCE_STATEMENT',
  'RESERVATION_CONFIRMATION',
  'CUSTOM',
] as const

export const documentKindLabel = (kind: string, language: string = 'FR') => {
  const fr: Record<string, string> = {
    FUND_CALL: 'Appel de fonds',
    PAYMENT_RECEIPT: 'Reçu de paiement',
    BALANCE_STATEMENT: 'Relevé de solde',
    RESERVATION_CONFIRMATION: 'Confirmation de réservation',
    CUSTOM: 'Document libre',
  }
  const ar: Record<string, string> = {
    FUND_CALL: 'طلب دفع',
    PAYMENT_RECEIPT: 'وصل أداء',
    BALANCE_STATEMENT: 'كشف الرصيد',
    RESERVATION_CONFIRMATION: 'تأكيد الحجز',
    CUSTOM: 'وثيقة حرة',
  }
  return (language === 'AR' ? ar : fr)[kind] || kind
}

export const DOCUMENT_LANGUAGES = ['FR', 'AR', 'BILINGUAL'] as const
export const documentLanguageLabel = (language: string) =>
  ({ FR: 'Français', AR: 'العربية (arabe)', BILINGUAL: 'Bilingue FR/AR' })[language] || language

// Variables disponibles dans les modèles. Les montants sont des nombres
// formatés au centime sans devise : le modèle ajoute MAD ou درهم.
export const documentKeys = [
  'societe',
  'acquereur',
  'lot',
  'projet',
  'ville',
  'prix',
  'paye',
  'sequestre',
  'solde',
  'montant',
  'echeance',
  'date',
  'reference',
  'tf_mere',
  'tf_individuel',
  'quote_part',
  'notaire',
] as const

export function renderDocument(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole,
  )
}

export function unknownDocumentKeys(template: string) {
  return [...template.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .filter((k) => !(documentKeys as readonly string[]).includes(k))
}

// Montant exact au centime depuis des centimes entiers : « 1 234 567,89 ».
export function exactAmount(cents: number) {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${sign}${whole},${String(abs % 100).padStart(2, '0')}`
}

type Builtin = { title: string; body: string }

const builtinFr: Record<string, Builtin> = {
  FUND_CALL: {
    title: 'Appel de fonds — lot {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'Appel de fonds {reference} du {date}',
      '',
      'Bonjour {acquereur},',
      '',
      'Conformément à l’échéancier de votre dossier, nous vous prions de bien vouloir régler la somme de {montant} MAD au titre de l’échéance « {echeance} » du lot {lot} du programme {projet} à {ville}.',
      '',
      'Prix convenu : {prix} MAD · déjà payé : {paye} MAD · solde restant : {solde} MAD.',
      'Titre foncier mère : {tf_mere} · titre individuel : {tf_individuel} · quote-part : {quote_part}.',
      '',
      'Nous vous remercions de votre confiance et restons à votre disposition.',
    ].join('\n'),
  },
  PAYMENT_RECEIPT: {
    title: 'Reçu de paiement — lot {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'Reçu de paiement {reference} du {date}',
      '',
      'Nous accusons réception du versement de {montant} MAD effectué par {acquereur} pour le lot {lot} du programme {projet} à {ville}.',
      '',
      'Prix convenu : {prix} MAD · total payé à ce jour : {paye} MAD · solde restant : {solde} MAD.',
      '',
      'Ce reçu atteste du versement enregistré dans votre dossier ; il ne vaut pas quittance définitive du prix.',
    ].join('\n'),
  },
  BALANCE_STATEMENT: {
    title: 'Relevé de solde — lot {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'Relevé de solde {reference} au {date}',
      '',
      'Acquéreur : {acquereur} · lot {lot} · programme {projet} à {ville}.',
      '',
      'Prix convenu : {prix} MAD',
      'Payé à ce jour : {paye} MAD (dont séquestre chez le notaire : {sequestre} MAD)',
      'Solde restant : {solde} MAD',
      '',
      'Titre foncier mère : {tf_mere} · titre individuel : {tf_individuel} · quote-part : {quote_part}.',
      'Notaire : {notaire}.',
    ].join('\n'),
  },
  RESERVATION_CONFIRMATION: {
    title: 'Confirmation de réservation — lot {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'Confirmation de réservation {reference} du {date}',
      '',
      'Bonjour {acquereur},',
      '',
      'Nous vous confirmons la réservation du lot {lot} du programme {projet} à {ville}, au prix convenu de {prix} MAD.',
      'Titre foncier mère : {tf_mere} · titre individuel : {tf_individuel} · quote-part : {quote_part}.',
      'Votre dossier est suivi par l’étude de {notaire}.',
      '',
      'Cette confirmation ne vaut pas compromis de vente ; les conditions définitives figurent dans l’acte notarié.',
    ].join('\n'),
  },
  CUSTOM: {
    title: 'Document — lot {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'Document {reference} du {date} — {acquereur}, lot {lot}, programme {projet} à {ville}.',
      'Prix convenu : {prix} MAD · payé : {paye} MAD · solde : {solde} MAD.',
    ].join('\n'),
  },
}

const builtinAr: Record<string, Builtin> = {
  FUND_CALL: {
    title: 'طلب دفع — القطعة {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'طلب دفع {reference} بتاريخ {date}',
      '',
      'السلام عليكم {acquereur}،',
      '',
      'طبقاً لجدول الأداء الخاص بملفكم، نرجو منكم أداء مبلغ {montant} درهم برسم الاستحقاق «{echeance}» المتعلق بالقطعة {lot} بمشروع {projet} بمدينة {ville}.',
      '',
      'الثمن المتفق عليه: {prix} درهم · المؤدى إلى اليوم: {paye} درهم · الرصيد المتبقي: {solde} درهم.',
      'الرسم العقاري الأم: {tf_mere} · الرسم الفردي: {tf_individuel} · الحصة: {quote_part}.',
      '',
      'نشكركم على ثقتكم ونبقى رهن إشارتكم.',
    ].join('\n'),
  },
  PAYMENT_RECEIPT: {
    title: 'وصل أداء — القطعة {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'وصل أداء {reference} بتاريخ {date}',
      '',
      'نشهد بأننا توصلنا بمبلغ {montant} درهم من طرف {acquereur} برسم القطعة {lot} بمشروع {projet} بمدينة {ville}.',
      '',
      'الثمن المتفق عليه: {prix} درهم · مجموع المؤدى إلى اليوم: {paye} درهم · الرصيد المتبقي: {solde} درهم.',
      '',
      'يثبت هذا الوصل الأداء المسجل في ملفكم، ولا يعد إبراءً نهائياً من الثمن.',
    ].join('\n'),
  },
  BALANCE_STATEMENT: {
    title: 'كشف الرصيد — القطعة {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'كشف الرصيد {reference} بتاريخ {date}',
      '',
      'المقتني: {acquereur} · القطعة {lot} · مشروع {projet} بمدينة {ville}.',
      '',
      'الثمن المتفق عليه: {prix} درهم',
      'المؤدى إلى اليوم: {paye} درهم (منه لدى الموثق: {sequestre} درهم)',
      'الرصيد المتبقي: {solde} درهم',
      '',
      'الرسم العقاري الأم: {tf_mere} · الرسم الفردي: {tf_individuel} · الحصة: {quote_part}.',
      'الموثق: {notaire}.',
    ].join('\n'),
  },
  RESERVATION_CONFIRMATION: {
    title: 'تأكيد الحجز — القطعة {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'تأكيد الحجز {reference} بتاريخ {date}',
      '',
      'السلام عليكم {acquereur}،',
      '',
      'نؤكد لكم حجز القطعة {lot} بمشروع {projet} بمدينة {ville}، بالثمن المتفق عليه {prix} درهم.',
      'الرسم العقاري الأم: {tf_mere} · الرسم الفردي: {tf_individuel} · الحصة: {quote_part}.',
      'يتتبع ملفكم مكتب الموثق {notaire}.',
      '',
      'لا يعد هذا التأكيد عقداً تمهيدياً للبيع؛ الشروط النهائية واردة في العقد الموثق.',
    ].join('\n'),
  },
  CUSTOM: {
    title: 'وثيقة — القطعة {lot} ({projet})',
    body: [
      '{societe}',
      '',
      'وثيقة {reference} بتاريخ {date} — {acquereur}، القطعة {lot}، مشروع {projet} بمدينة {ville}.',
      'الثمن المتفق عليه: {prix} درهم · المؤدى: {paye} درهم · الرصيد: {solde} درهم.',
    ].join('\n'),
  },
}

// Modèle intégré pour un type et une langue. Bilingue = bloc français puis
// bloc arabe, séparés, rendus avec les mêmes valeurs exactes.
export function builtinTemplate(kind: string, language: string): Builtin {
  const fr = builtinFr[kind] || builtinFr.CUSTOM
  const ar = builtinAr[kind] || builtinAr.CUSTOM
  if (language === 'AR') return ar
  if (language === 'BILINGUAL')
    return {
      title: fr.title + ' / ' + ar.title,
      body: fr.body + '\n\n———\n\n' + ar.body,
    }
  return fr
}
