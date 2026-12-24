'use client'
import { useEffect, useState } from 'react'
import { CircleHelp, X, Check, Download, Rocket } from 'lucide-react'
import { useApp, downloadBlob } from './context'
import {
  HELP,
  IMPORT_TEMPLATE_CSV,
  IMPORT_TEMPLATE_NAME,
  onboardingProgress,
  type HelpSpace,
} from '../lib/autonomy'

// Aide contextuelle FR/AR : un bouton dans l'en-tête, un panneau court avec
// le but de l'espace, trois gestes et un exemple. Aucun jargon.
export function HelpButton({ space }: { space: HelpSpace }) {
  const [openHelp, setOpenHelp] = useState(false)
  const [lang, setLang] = useState<'fr' | 'ar'>('fr')
  const help = HELP[space][lang]
  return (
    <>
      <button
        className="iconbtn"
        aria-label="Aide de cet espace"
        title="Aide"
        onClick={() => setOpenHelp(true)}
      >
        <CircleHelp />
      </button>
      {openHelp && (
        <div className="veil" role="dialog" aria-modal="true" aria-label={help.title}>
          <section className="panel" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <div className="panelTop">
              <strong>{help.title}</strong>
              <span className="actions">
                <button className="btn" onClick={() => setLang(lang === 'fr' ? 'ar' : 'fr')}>
                  {lang === 'fr' ? 'العربية' : 'Français'}
                </button>
                <button className="iconbtn" aria-label="Fermer l’aide" onClick={() => setOpenHelp(false)}>
                  <X />
                </button>
              </span>
            </div>
            <p>{help.purpose}</p>
            <ol>
              {help.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p>
              <em>{help.example}</em>
            </p>
          </section>
        </div>
      )}
    </>
  )
}

// Onboarding première société : les étapes se cochent toutes seules quand la
// donnée existe, l'utilisateur peut quitter et reprendre. Masquable, le choix
// est gardé dans le navigateur.
export function OnboardingPanel() {
  const { data, rows, go, open, preview } = useApp()
  const [hidden, setHidden] = useState(true)
  useEffect(() => {
    setHidden(localStorage.getItem('oro-onboarding-hidden') === '1')
  }, [])
  const state = {
    hasCompany: data.orgs.length > 0,
    hasProject: data.projects.length > 0,
    hasUnits: rows.units.length > 0,
    hasDeal: rows.deals.length > 0,
    hasTeam: 'team' in data && Array.isArray(data.team) && data.team.length > 1,
  }
  const progress = onboardingProgress(state)
  if (preview || hidden || progress.complete) return null
  const act = (id: string) => {
    if (id === 'hasCompany' || id === 'hasTeam') go('settings')
    else if (id === 'hasProject') go('settings')
    else if (id === 'hasUnits') open('import')
    else if (id === 'hasDeal') open('deal')
  }
  return (
    <section className="panel" aria-label="Démarrage guidé">
      <div className="panelTop">
        <strong>
          <Rocket size={17} /> Démarrage guidé — {progress.done}/{progress.total} étapes
        </strong>
        <button
          className="btn"
          onClick={() => {
            localStorage.setItem('oro-onboarding-hidden', '1')
            setHidden(true)
          }}
        >
          Masquer
        </button>
      </div>
      <p>
        Avancez à votre rythme : chaque étape se coche toute seule, vous pouvez quitter et reprendre
        plus tard.
      </p>
      <ol>
        {progress.next &&
          [progress.next].map((step) => (
            <li key={step.id}>
              <strong>{step.title}</strong> — {step.detail}{' '}
              <button className="btn primary" onClick={() => act(step.id)}>
                {step.action}
              </button>
              {step.id === 'hasUnits' && (
                <button
                  className="btn"
                  onClick={() =>
                    downloadBlob(
                      new Blob(['\uFEFF' + IMPORT_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }),
                      IMPORT_TEMPLATE_NAME,
                    )
                  }
                >
                  <Download size={15} /> Télécharger le modèle Excel/CSV
                </button>
              )}
            </li>
          ))}
      </ol>
      <p>
        {onboardingProgress(state).done > 0 && (
          <>
            <Check size={15} /> Déjà fait :{' '}
            {['Société', 'Programme', 'Lots', 'Première vente', 'Équipe']
              .filter((_, i) => Object.values(state)[i])
              .join(', ')}
          </>
        )}
      </p>
    </section>
  )
}
