// Socle i18n FR/EN/AR : parité des clés du shell garantie par TypeScript.
// Le contenu métier historique et les modèles personnalisés restent dans
// leur langue d'origine ; les libellés système ci-dessous sont traduits.
export const LOCALES = ['fr', 'en', 'ar'] as const
export type Locale = (typeof LOCALES)[number]
export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
export const localeDir = (locale: Locale) => (locale === 'ar' ? 'rtl' : 'ltr')
const intlLocale: Record<Locale, string> = { fr: 'fr-MA', en: 'en-MA', ar: 'ar-MA' }

export const shellText = {
  fr: {
    home: 'Cockpit', units: 'Stock', deals: 'Dossiers', vault: 'Coffre notarial',
    finance: 'Finance', settings: 'Paramètres', search: 'Recherche globale',
    refresh: 'Actualiser', logout: 'Déconnexion', language: 'Langue',
    skip: 'Aller au contenu', navigation: 'Navigation principale',
    available: 'Disponible', reserved: 'Réservé', sold: 'Vendu', closed: 'Clôturé',
    inProgress: 'En cours', cancelled: 'Annulé', open: 'Ouvert', resolved: 'Résolu',
  },
  en: {
    home: 'Dashboard', units: 'Inventory', deals: 'Deals', vault: 'Notary vault',
    finance: 'Finance', settings: 'Settings', search: 'Global search',
    refresh: 'Refresh', logout: 'Sign out', language: 'Language',
    skip: 'Skip to content', navigation: 'Main navigation',
    available: 'Available', reserved: 'Reserved', sold: 'Sold', closed: 'Closed',
    inProgress: 'In progress', cancelled: 'Cancelled', open: 'Open', resolved: 'Resolved',
  },
  ar: {
    home: 'لوحة القيادة', units: 'المخزون', deals: 'الملفات', vault: 'خزنة الموثق',
    finance: 'المالية', settings: 'الإعدادات', search: 'البحث العام',
    refresh: 'تحديث', logout: 'تسجيل الخروج', language: 'اللغة',
    skip: 'الانتقال إلى المحتوى', navigation: 'التنقل الرئيسي',
    available: 'متاح', reserved: 'محجوز', sold: 'مباع', closed: 'مغلق',
    inProgress: 'قيد المعالجة', cancelled: 'ملغى', open: 'مفتوح', resolved: 'تم الحل',
  },
} as const satisfies Record<Locale, Record<string, string>>
export type ShellKey = keyof (typeof shellText)['fr']
export const tShell = (locale: Locale, key: ShellKey) => shellText[locale][key]

const statusText: Record<string, Record<Locale, string>> = {
  AVAILABLE: { fr: 'Disponible', en: 'Available', ar: 'متاح' },
  reserved: { fr: 'Réservé', en: 'Reserved', ar: 'محجوز' },
  COMPROMIS: { fr: 'Compromis', en: 'Preliminary contract', ar: 'عقد ابتدائي' },
  SOLD: { fr: 'Vendu', en: 'Sold', ar: 'مباع' },
  CLOSED: { fr: 'Clôturé', en: 'Closed', ar: 'مغلق' },
  ACTIVE: { fr: 'En cours', en: 'Active', ar: 'قيد المعالجة' },
  CANCELLED: { fr: 'Annulé', en: 'Cancelled', ar: 'ملغى' },
  OPEN: { fr: 'Ouvert', en: 'Open', ar: 'مفتوح' },
  IN_PROGRESS: { fr: 'En traitement', en: 'In progress', ar: 'قيد المعالجة' },
  RESOLVED: { fr: 'Résolu', en: 'Resolved', ar: 'تم الحل' },
}
export const labelLocale = (code: string, locale: Locale, fallback: string) =>
  statusText[code]?.[locale] || fallback

export const formatMoneyLocale = (value: number | string, locale: Locale) =>
  new Intl.NumberFormat(intlLocale[locale], {
    style: 'currency', currency: 'MAD', maximumFractionDigits: 2,
  }).format(Number(value))
export const formatDateLocale = (value: string | null | undefined, locale: Locale) => {
  if (!value) return '—'
  const date = new Date(value.slice(0, 10) + 'T12:00:00')
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(intlLocale[locale], { timeZone: 'Africa/Casablanca' }).format(date)
}
export const formatNumberLocale = (value: number | string, locale: Locale) =>
  new Intl.NumberFormat(intlLocale[locale], { maximumFractionDigits: 2 }).format(Number(value))
