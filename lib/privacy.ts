// Lot 5 loi 09-08 — libellés et masquage purs, partagés serveur et
// interface. La CIN est chiffrée côté serveur (AES-256-GCM, clé par variable
// d'environnement, jamais commitée) et affichée masquée selon les rôles :
// seuls ADMIN, DAF et JURIDIQUE peuvent la révéler, chaque révélation est
// journalisée. Consentements horodatés par finalité, export des données de
// l'acquéreur et anonymisation tracée complètent le dispositif. Ces textes
// sont des réglages de départ à valider par votre conseil, pas un avis
// juridique.

export const PRIVACY_NOTICE =
  'Loi 09-08 : la CIN est chiffrée au repos et masquée à l’écran ; sa révélation est réservée aux rôles ADMIN, DAF et JURIDIQUE et journalisée. Les consentements sont horodatés par finalité, l’export et l’anonymisation sont tracés au journal d’accès.'

export const CONSENT_PURPOSES = ['SALE_MANAGEMENT', 'PORTAL', 'DOCUMENT_SHARING', 'MARKETING', 'WHATSAPP'] as const

export const consentPurposeLabel = (purpose: string, language: string = 'FR') => {
  const fr: Record<string, string> = {
    SALE_MANAGEMENT: 'Gestion de la vente et du dossier notarié',
    PORTAL: 'Portail acquéreur (avancement, échéances, documents)',
    DOCUMENT_SHARING: 'Partage de documents générés au portail',
    MARKETING: 'Informations commerciales',
    WHATSAPP: 'Messages WhatsApp (brouillons préparés, aucun envoi automatique)',
  }
  const ar: Record<string, string> = {
    SALE_MANAGEMENT: 'تدبير البيع والملف لدى الموثق',
    PORTAL: 'فضاء المقتني (تقدم الأشغال، الاستحقاقات، الوثائق)',
    DOCUMENT_SHARING: 'مشاركة الوثائق في فضاء المقتني',
    MARKETING: 'معلومات تجارية',
    WHATSAPP: 'رسائل واتساب (مسودات محضرة، دون إرسال تلقائي)',
  }
  return (language === 'AR' ? ar : fr)[purpose] || purpose
}

// Normalisation d'une CIN saisie : majuscules, sans espaces ni tirets.
// Format volontairement tolérant (lettres et chiffres), la pièce fait foi.
export function normalizeCin(raw: string) {
  return raw.toUpperCase().replace(/[\s-]/g, '')
}

export const validCin = (cin: string) => /^[A-Z0-9]{4,20}$/.test(cin)

// Affichage masqué : seuls les 2 derniers caractères restent visibles.
export const maskCin = (last2: string | null | undefined) =>
  last2 ? '••••••' + last2 : null

export const privacyNoticeText = (version: string, language: string = 'FR') =>
  language === 'AR'
    ? `إشعار الخصوصية (الإصدار ${version}) — طبقاً للقانون 09-08 المتعلق بحماية الأشخاص الذاتيين تجاه معالجة المعطيات ذات الطابع الشخصي، تُعالج معطياتكم لتدبير ملف اقتنائكم: الهوية، وسائل الاتصال، الأداءات، الاستحقاقات والوثائق. رقم بطاقتكم الوطنية مشفر ولا يظهر إلا مقنّعاً. يمكنكم الولوج إلى معطياتكم وتصحيحها والتعرض على معالجتها لدى مصلحتنا. قبولكم يفتح فضاء المقتني؛ ويمكنكم سحب موافقتكم في أي وقت.`
    : `Notice de confidentialité (version ${version}) — Conformément à la loi 09-08 relative à la protection des personnes physiques à l’égard du traitement des données à caractère personnel, vos données sont traitées pour la gestion de votre dossier d’acquisition : identité, coordonnées, paiements, échéances et documents. Votre numéro de CIN est chiffré et n’apparaît que masqué. Vous disposez d’un droit d’accès, de rectification et d’opposition auprès de notre service. Votre acceptation ouvre le portail acquéreur ; vous pouvez retirer votre consentement à tout moment.`
