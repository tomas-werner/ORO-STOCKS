// Lot 7 — Autonomie : aide contextuelle FR/AR, onboarding guidé, modèle
// d'import et modèles de démarrage. Textes courts, exemples concrets, aucun
// jargon. Les profils VEFA proposés sont des exemples paramétrables : ils ne
// remplacent pas un notaire et aucun pourcentage n'est une règle légale.
import type { Page } from './model'
import { DOCUMENT_KINDS, DOCUMENT_LANGUAGES } from './bilingual'

export type HelpSpace = Page | 'portal'
export type HelpText = { title: string; purpose: string; steps: string[]; example: string }

export const HELP: Record<HelpSpace, { fr: HelpText; ar: HelpText }> = {
  home: {
    fr: {
      title: 'Cockpit',
      purpose: 'Voir en un coup d’œil ce qui demande votre attention aujourd’hui.',
      steps: [
        'Regardez les dossiers en retard en premier.',
        'Cliquez une alerte pour ouvrir directement le dossier concerné.',
        'Vérifiez le stock disponible avant de promettre un lot à un client.',
      ],
      example: 'Exemple : 3 dossiers en retard = 3 relances notaire à préparer.',
    },
    ar: {
      title: 'لوحة القيادة',
      purpose: 'رؤية ما يحتاج إلى انتباهكم اليوم في لمحة واحدة.',
      steps: [
        'انظروا أولاً إلى الملفات المتأخرة.',
        'انقروا على تنبيه لفتح الملف المعني مباشرة.',
        'تحققوا من المخزون المتاح قبل وعد عميل بأي قطعة.',
      ],
      example: 'مثال: 3 ملفات متأخرة = 3 تذكيرات للموثق يجب تحضيرها.',
    },
  },
  units: {
    fr: {
      title: 'Stock & Lots',
      purpose: 'Savoir à tout moment quels lots sont libres, optionnés ou vendus.',
      steps: [
        'Importez votre grille Excel avec le modèle téléchargeable.',
        'Posez une option avant de promettre un lot : elle expire toute seule.',
        'Un lot vendu ne peut plus être promis à un autre client.',
      ],
      example: 'Exemple : lot A12 optionné 7 jours, le client suivant va en liste d’attente.',
    },
    ar: {
      title: 'المخزون والقطع',
      purpose: 'معرفة القطع الحرة أو المحجوزة أو المباعة في أي وقت.',
      steps: [
        'استوردوا جدول إكسل الخاص بكم باستعمال النموذج القابل للتحميل.',
        'ضعوا خياراً قبل وعد أي عميل: ينتهي الخيار تلقائياً.',
        'القطعة المباعة لا يمكن وعد عميل آخر بها.',
      ],
      example: 'مثال: القطعة A12 محجوزة 7 أيام، العميل الموالي يدخل قائمة الانتظار.',
    },
  },
  deals: {
    fr: {
      title: 'Dossiers & Actes',
      purpose: 'Suivre chaque vente, de la réservation à l’acte définitif.',
      steps: [
        'Créez le dossier : le lot est réservé pour ce client.',
        'Avancez les étapes au rythme du notaire, sans rien perdre.',
        'En cas de désistement, la résiliation libère le lot proprement.',
      ],
      example: 'Exemple : compromis signé = passez le dossier à l’étape suivante.',
    },
    ar: {
      title: 'الملفات والعقود',
      purpose: 'تتبع كل عملية بيع من الحجز إلى العقد النهائي.',
      steps: [
        'أنشئوا الملف: تُحجز القطعة لهذا العميل.',
        'تقدموا في المراحل حسب وتيرة الموثق دون فقدان أي شيء.',
        'عند التراجع، يحرر الفسخ القطعة بشكل نظيف.',
      ],
      example: 'مثال: تم توقيع الوعد بالبيع = مرروا الملف إلى المرحلة الموالية.',
    },
  },
  vault: {
    fr: {
      title: 'Coffre Notaire',
      purpose: 'Garder les pièces des dossiers en sécurité et prouver leur intégrité.',
      steps: [
        'Déposez le PDF de chaque acte sur son dossier.',
        'L’empreinte du fichier est vérifiée à chaque lecture.',
        'Un PDF modifié après dépôt est refusé automatiquement.',
      ],
      example: 'Exemple : acte de vente déposé, empreinte vérifiée, lien de 60 secondes.',
    },
    ar: {
      title: 'خزنة الموثق',
      purpose: 'حفظ وثائق الملفات بأمان وإثبات سلامتها.',
      steps: [
        'أودعوا ملف PDF لكل عقد في ملفه.',
        'يتم التحقق من بصمة الملف عند كل قراءة.',
        'يُرفض تلقائياً أي ملف عُدّل بعد الإيداع.',
      ],
      example: 'مثال: عقد بيع مودع، بصمة متحقق منها، رابط صالح 60 ثانية.',
    },
  },
  finance: {
    fr: {
      title: 'Finance & TVA',
      purpose: 'Savoir ce qui est encaissé, ce qui reste dû et quels chèques arrivent.',
      steps: [
        'Saisissez chaque paiement sur le dossier du client.',
        'Suivez les chèques en portefeuille et leurs échéances.',
        'Exportez les encaissements pour votre comptable en un clic.',
      ],
      example: 'Exemple : chèque de 50 000 MAD échéance le 15, remise en banque préparée.',
    },
    ar: {
      title: 'المالية والضريبة على القيمة المضافة',
      purpose: 'معرفة ما تم تحصيله وما تبقى والشيكات القادمة.',
      steps: [
        'سجلوا كل أداء في ملف العميل.',
        'تتبعوا الشيكات في المحفظة وتواريخ استحقاقها.',
        'صدّروا التحصيلات لمحاسبكم بنقرة واحدة.',
      ],
      example: 'مثال: شيك بقيمة 50.000 درهم يستحق يوم 15، إيداع بنكي محضر.',
    },
  },
  settings: {
    fr: {
      title: 'Paramètres',
      purpose: 'Régler votre société, vos accès et vos modèles une seule fois.',
      steps: [
        'Créez les comptes de l’équipe avec le bon rôle.',
        'Choisissez les durées d’option et les alertes qui vous conviennent.',
        'Préparez vos modèles de documents FR, AR ou bilingues.',
      ],
      example: 'Exemple : option 7 jours, alerte chèque 3 jours avant échéance.',
    },
    ar: {
      title: 'الإعدادات',
      purpose: 'ضبط شركتكم وحساباتكم ونماذجكم مرة واحدة.',
      steps: [
        'أنشئوا حسابات الفريق بالدور المناسب.',
        'اختاروا مدد الخيار والتنبيهات التي تناسبكم.',
        'حضروا نماذج وثائقكم بالفرنسية أو العربية أو بهما معاً.',
      ],
      example: 'مثال: خيار 7 أيام، تنبيه شيك 3 أيام قبل الاستحقاق.',
    },
  },
  portal: {
    fr: {
      title: 'Portail Acquéreur',
      purpose: 'Le client suit son achat tout seul, sans vous appeler.',
      steps: [
        'Envoyez le lien personnel du portail à l’acquéreur.',
        'Il voit l’avancement, ses échéances et ses paiements.',
        'Il dépose ses demandes SAV directement dans le portail.',
      ],
      example: 'Exemple : le client voit son prochain appel de fonds et le solde restant.',
    },
    ar: {
      title: 'بوابة المشتري',
      purpose: 'يتتبع العميل شراءه بنفسه دون الاتصال بكم.',
      steps: [
        'أرسلوا رابط البوابة الشخصي إلى المشتري.',
        'يرى التقدم واستحقاقاته وأداءاته.',
        'يودع طلبات خدمة ما بعد البيع مباشرة في البوابة.',
      ],
      example: 'مثال: يرى العميل طلب الأموال الموالي والرصيد المتبقي.',
    },
  },
}

export type OnboardingState = {
  hasCompany: boolean
  hasProject: boolean
  hasUnits: boolean
  hasDeal: boolean
  hasTeam: boolean
}
export type OnboardingStep = {
  id: keyof OnboardingState
  title: string
  detail: string
  done: boolean
  action: string
}

// Parcours première société : chaque étape se coche toute seule quand la
// donnée existe, donc l'utilisateur peut quitter et reprendre à tout moment.
export function onboardingSteps(state: OnboardingState): OnboardingStep[] {
  return [
    {
      id: 'hasCompany',
      title: 'Votre société',
      detail: 'Le nom de votre société apparaît en haut à gauche. Vérifiez-le dans Paramètres.',
      done: state.hasCompany,
      action: 'Ouvrir les paramètres',
    },
    {
      id: 'hasProject',
      title: 'Votre premier programme',
      detail: 'Créez le programme avec son TF mère et son permis de construire si vous les avez.',
      done: state.hasProject,
      action: 'Créer un programme',
    },
    {
      id: 'hasUnits',
      title: 'Vos lots, importés depuis Excel',
      detail: 'Téléchargez le modèle, remplissez une ligne par lot, puis importez. Les erreurs sont expliquées ligne par ligne, rien n’est ajouté tant que tout n’est pas correct.',
      done: state.hasUnits,
      action: 'Importer mes lots',
    },
    {
      id: 'hasDeal',
      title: 'Votre première vente',
      detail: 'Posez une option sur un lot ou créez un dossier : le lot est protégé pour ce client.',
      done: state.hasDeal,
      action: 'Nouveau dossier',
    },
    {
      id: 'hasTeam',
      title: 'Votre équipe',
      detail: 'Invitez vos collaborateurs avec le bon rôle : chacun ne voit que son travail.',
      done: state.hasTeam,
      action: 'Gérer les accès',
    },
  ]
}
export const onboardingProgress = (state: OnboardingState) => {
  const steps = onboardingSteps(state)
  const done = steps.filter((s) => s.done).length
  return { done, total: steps.length, complete: done === steps.length, next: steps.find((s) => !s.done) }
}

// Modèle d'import téléchargeable : mêmes en-têtes que le contrôle d'import,
// deux lignes d'exemple à remplacer.
export const IMPORT_TEMPLATE_CSV =
  'lot_code;tf_individuel;kind;area;base_price;availability;tf_mere\r\n' +
  'A12;12345/61;Appartement;85,50;950000;Disponible;6789/61\r\n' +
  'B03;12346/61;Appartement;102,00;1150000;Disponible;6789/61\r\n'
export const IMPORT_TEMPLATE_NAME = 'modele-import-lots-oro-stocks.csv'

// Erreurs d'import traduites en langage simple, avec le geste pour corriger.
export function explainImportError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('en-têtes') || m.includes('en-tete'))
    return 'Les titres de colonnes ne sont pas ceux du modèle. Téléchargez le modèle et gardez sa première ligne telle quelle.'
  if (m.includes('tf mère') || m.includes('tf mere'))
    return 'Il manque le numéro du titre foncier mère du programme sur une ligne. Recopiez le même numéro sur toutes les lignes du programme.'
  if (m.includes('disponibilité') || m.includes('disponibilite'))
    return 'Un lot n’est pas marqué « Disponible ». N’importez que des lots libres, sans vente ni compromis en cours.'
  if (m.includes('surface'))
    return 'Une surface est mal écrite. Écrivez un nombre simple, par exemple 85,50, sans unité.'
  if (m.includes('prix'))
    return 'Un prix est mal écrit. Écrivez un nombre simple en dirhams, par exemple 950000, sans « MAD » ni espace.'
  if (m.includes('format texte') || m.includes('zéros'))
    return 'Excel a transformé un numéro de lot ou de titre en nombre et a perdu les zéros. Mettez ces colonnes au format Texte avant de saisir.'
  if (m.includes('5 mo') || m.includes('trop volumineux'))
    return 'Le fichier est trop gros. Découpez-le en plusieurs imports de 2 000 lots maximum.'
  if (m.includes('csv') || m.includes('xlsx') || m.includes('classeur'))
    return 'Le fichier n’est pas lisible. Enregistrez-le en .xlsx ou .csv depuis Excel, puis réessayez.'
  return message
}

// Modèles de démarrage : documents intégrés FR/AR/bilingues, profils VEFA
// exemples et vues par défaut par rôle. Tout est paramétrable ensuite.
export const STARTER_DOCUMENTS = DOCUMENT_KINDS.flatMap((kind) =>
  DOCUMENT_LANGUAGES.map((language) => ({ kind, language })),
)
export const STARTER_VEFA_PROFILES = [
  {
    name: 'Exemple — 4 étapes simples',
    notice: 'Exemple paramétrable par la société. Ne remplace pas un notaire, un expert-comptable ni un conseil juridique ; la société est responsable de ses paramètres VEFA, TVA et séquestres.',
    lines: [
      { label: 'Réservation', percent: 10 },
      { label: 'Fondations', percent: 20 },
      { label: 'Gros œuvre', percent: 40 },
      { label: 'Remise des clés', percent: 30 },
    ],
  },
  {
    name: 'Exemple — 6 étapes progressives',
    notice: 'Exemple paramétrable par la société. Ne remplace pas un notaire, un expert-comptable ni un conseil juridique ; la société est responsable de ses paramètres VEFA, TVA et séquestres.',
    lines: [
      { label: 'Réservation', percent: 5 },
      { label: 'Contrat préliminaire', percent: 10 },
      { label: 'Fondations', percent: 15 },
      { label: 'Gros œuvre', percent: 30 },
      { label: 'Finitions', percent: 25 },
      { label: 'Remise des clés', percent: 15 },
    ],
  },
] as const
export const STARTER_VIEWS: Record<string, { name: string; grid: string; hidden: string[] }[]> = {
  ADMIN: [{ name: 'Vue direction', grid: 'units', hidden: [] }],
  DAF: [
    { name: 'Reste à recouvrer', grid: 'finance', hidden: [] },
    { name: 'Stock valorisé', grid: 'units', hidden: [] },
  ],
  JURIDIQUE: [
    { name: 'Dossiers notaire', grid: 'deals', hidden: [] },
    { name: 'Pièces à vérifier', grid: 'vault', hidden: [] },
  ],
  COMPTABLE: [{ name: 'Encaissements du mois', grid: 'finance', hidden: [] }],
  COMMERCIAL: [{ name: 'Lots disponibles', grid: 'units', hidden: [] }],
}
export const AUTONOMY_NOTICE =
  'Objectif ORO-STOCKS : rendre l’utilisateur autonome. Onboarding guidé, aide FR/AR dans chaque espace et modèles prêts à l’emploi pour démarrer sans consultant.'
