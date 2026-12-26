'use client'
import { useCallback, useEffect, useState } from 'react'
import { Logo } from './context'
import { dateFR, label } from '../lib/shared'
import { consentPurposeLabel } from '../lib/privacy'
import { documentKindLabel } from '../lib/bilingual'
import { HelpButton } from './Autonomy'

type PortalData = Record<string, any>

const texts = {
  FR: {
    title: 'Portail acquéreur',
    loading: 'Chargement de votre dossier…',
    accept: 'J’accepte et j’ouvre mon portail',
    withdraw: 'Retirer mon consentement',
    withdrawn: 'Consentement retiré. Votre portail est fermé ; contactez votre promoteur pour le rouvrir.',
    balance: 'Votre situation',
    price: 'Prix convenu',
    paid: 'Payé',
    escrow: 'En séquestre chez le notaire',
    remaining: 'Solde restant',
    progress: 'Avancement du chantier',
    installments: 'Échéancier',
    calls: 'Appels de fonds',
    payments: 'Paiements enregistrés',
    cheques: 'Chèques / effets remis',
    acts: 'Actes notariés',
    landTitle: 'Titre foncier',
    documents: 'Vos documents',
    requests: 'Vos demandes (SAV)',
    newRequest: 'Nouvelle demande',
    subject: 'Objet',
    message: 'Message',
    send: 'Envoyer la demande',
    sent: 'Demande envoyée à votre promoteur.',
    kind: 'Type',
    response: 'Réponse du promoteur',
    mad: 'MAD',
    expires: 'Lien valable jusqu’au',
    noData: 'Aucun élément pour le moment.',
    due: 'échéance',
    remainingLine: 'reste',
    overdue: 'EN RETARD',
  },
  AR: {
    title: 'فضاء المقتني',
    loading: 'جارٍ تحميل ملفكم…',
    accept: 'أوافق وأفتح فضائي',
    withdraw: 'سحب موافقتي',
    withdrawn: 'تم سحب الموافقة. فضاؤكم مغلق؛ اتصلوا بالمنعش العقاري لإعادة فتحه.',
    balance: 'وضعيتكم المالية',
    price: 'الثمن المتفق عليه',
    paid: 'المؤدى',
    escrow: 'لدى الموثق',
    remaining: 'الرصيد المتبقي',
    progress: 'تقدم الأشغال',
    installments: 'جدول الأداء',
    calls: 'طلبات الدفع',
    payments: 'الأداءات المسجلة',
    cheques: 'الشيكات / الكمبيالات المسلمة',
    acts: 'العقود الموثقة',
    landTitle: 'الرسم العقاري',
    documents: 'وثائقكم',
    requests: 'طلباتكم (خدمة ما بعد البيع)',
    newRequest: 'طلب جديد',
    subject: 'الموضوع',
    message: 'الرسالة',
    send: 'إرسال الطلب',
    sent: 'تم إرسال الطلب إلى المنعش العقاري.',
    kind: 'النوع',
    response: 'جواب المنعش العقاري',
    mad: 'درهم',
    expires: 'الرابط صالح إلى غاية',
    noData: 'لا شيء حالياً.',
    due: 'الاستحقاق',
    remainingLine: 'المتبقي',
    overdue: 'متأخر',
  },
  EN: {
    title: 'Buyer portal', loading: 'Loading your file…', accept: 'I accept and open my portal',
    withdraw: 'Withdraw my consent', withdrawn: 'Consent withdrawn. Your portal is closed; contact your developer to reopen it.',
    balance: 'Your balance', price: 'Agreed price', paid: 'Paid', escrow: 'Held by the notary',
    remaining: 'Remaining balance', progress: 'Construction progress', installments: 'Schedule',
    calls: 'Fund calls', payments: 'Recorded payments', cheques: 'Cheques / bills submitted',
    acts: 'Notary deeds', landTitle: 'Land title', documents: 'Your documents',
    requests: 'Your requests (after-sales)', newRequest: 'New request', subject: 'Subject',
    message: 'Message', send: 'Send request', sent: 'Request sent to your developer.',
    kind: 'Type', response: 'Developer response', mad: 'MAD', expires: 'Link valid until',
    noData: 'Nothing yet.', due: 'due', remainingLine: 'remaining', overdue: 'OVERDUE',
  },
} as const

export default function Portal({ token }: { token: string }) {
  const [data, setData] = useState<PortalData | null>(null)
  const [error, setError] = useState('')
  const [lang, setLang] = useState<'FR' | 'EN' | 'AR'>('FR')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const t = texts[lang]

  const call = useCallback(
    async (payload: Record<string, unknown>) => {
      const resp = await fetch('/api/portal', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ORO STOCKS' },
        body: JSON.stringify({ token, ...payload }),
      })
      const value = await resp.json().catch(() => ({}))
      if (!resp.ok) throw Error(value.error || 'Portail indisponible')
      return value as PortalData
    },
    [token],
  )

  const load = useCallback(async () => {
    try {
      setData(await call({ action: 'view' }))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [call])

  useEffect(() => {
    void load()
  }, [load])

  async function act(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="portal" lang={lang.toLowerCase()} dir={lang === 'AR' ? 'rtl' : 'ltr'}>
      <header className="portalHead">
        <Logo />
        <div className="chips" role="group" aria-label="Langue / Language / اللغة">
          <button className={lang === 'FR' ? 'on' : ''} onClick={() => setLang('FR')}>
            Français
          </button>
          <button className={lang === 'EN' ? 'on' : ''} onClick={() => setLang('EN')}>English</button>
          <button className={lang === 'AR' ? 'on' : ''} onClick={() => setLang('AR')}>
            العربية
          </button>
          <HelpButton space="portal" />
        </div>
      </header>
      <h1>{t.title}</h1>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {!data && !error && <p>{t.loading}</p>}
      {data?.consent_required && (
        <section className="panel">
          <h2>
            {data.company} · {data.project} · {data.lot}
          </h2>
          <p>{data.client}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{lang === 'AR' ? data.notice_ar : data.notice_fr}</p>
          <p>
            {consentPurposeLabel('PORTAL', lang)} · {t.expires} {dateFR(data.expires_at)}
          </p>
          {data.withdrawn ? (
            <p className="notice">{t.withdrawn}</p>
          ) : (
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await call({ action: 'consent', granted: true })
                  await load()
                })
              }
            >
              {t.accept}
            </button>
          )}
        </section>
      )}
      {data && !data.consent_required && (
        <>
          <section className="panel">
            <h2>
              {data.company} · {data.project} ({data.city}) · {data.lot}
            </h2>
            <p>
              {data.client} · {data.kind} · {data.area} m² · {label(data.deal_status)}
            </p>
            <h3>{t.balance}</h3>
            <div className="pair">
              <span>{t.price}</span>
              <b>
                {data.price} {t.mad}
              </b>
            </div>
            <div className="pair">
              <span>{t.paid}</span>
              <b>
                {data.paid} {t.mad} · {data.paid_pct} %
              </b>
            </div>
            <div className="pair">
              <span>{t.escrow}</span>
              <b>
                {data.escrow} {t.mad}
              </b>
            </div>
            <div className="pair">
              <span>{t.remaining}</span>
              <b>
                {data.balance} {t.mad}
              </b>
            </div>
            <h3>{t.landTitle}</h3>
            <div className="pair">
              <span>TF mère</span>
              <b>{data.tf_mere}</b>
            </div>
            <div className="pair">
              <span>TF individuel</span>
              <b>{data.tf_individuel || '—'}</b>
            </div>
            <div className="pair">
              <span>{data.title_status_label}</span>
              <b>{data.quote_part || '—'}</b>
            </div>
            <small>
              {t.expires} {dateFR(data.expires_at)}
            </small>
          </section>

          <section className="panel">
            <h3>{t.progress}</h3>
            {data.milestones.length ? (
              data.milestones.map((m: any, i: number) => (
                <div className="listline" key={i}>
                  <div>
                    <strong>{m.label}</strong>
                    <small>
                      {label(m.status)}
                      {m.reached_at ? ' · ' + dateFR(m.reached_at) : ''}
                      {m.planned_at && !m.reached_at ? ' · ' + dateFR(m.planned_at) : ''}
                      {m.evidence_note ? ' · ' + m.evidence_note : ''}
                    </small>
                    {m.photo_url && (
                      // Photo d'avancement fournie par le promoteur (URL HTTPS).
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="portalPhoto" src={m.photo_url} alt={m.label} loading="lazy" />
                    )}
                  </div>
                  <span className="badge">{label(m.status)}</span>
                </div>
              ))
            ) : (
              <p>{t.noData}</p>
            )}
          </section>

          <section className="panel">
            <h3>{t.installments}</h3>
            {data.installments.length ? (
              data.installments.map((i: any, n: number) => (
                <div className="listline" key={n}>
                  <div>
                    <strong>
                      {i.label} · {i.amount} {t.mad}
                    </strong>
                    <small>
                      {t.paid} {i.paid} · {t.remainingLine} {i.remaining}
                      {i.due_at ? ' · ' + t.due + ' ' + dateFR(i.due_at) : ''}
                      {i.overdue ? ' · ' + t.overdue : ''}
                    </small>
                  </div>
                  <span className={'badge ' + (i.overdue ? 'late' : '')}>{label(i.status)}</span>
                </div>
              ))
            ) : (
              <p>{t.noData}</p>
            )}
            <h3>{t.calls}</h3>
            {data.fund_calls.length ? (
              data.fund_calls.map((c: any, n: number) => (
                <div className="listline" key={n}>
                  <div>
                    <strong>
                      {c.reference} · {c.amount} {t.mad}
                    </strong>
                    <small>
                      {dateFR(c.issued_at)} · {t.due} {dateFR(c.due_at)}
                    </small>
                  </div>
                  <span className="badge">{label(c.status)}</span>
                </div>
              ))
            ) : (
              <p>{t.noData}</p>
            )}
          </section>

          <section className="panel">
            <h3>{t.payments}</h3>
            {data.payments.length ? (
              data.payments.map((p: any, n: number) => (
                <div className="listline" key={n}>
                  <div>
                    <strong>
                      {p.amount} {t.mad} · {p.method}
                    </strong>
                    <small>
                      {dateFR(p.paid_at)} · {p.reference}
                      {p.escrow ? ' · ' + t.escrow : ''}
                    </small>
                  </div>
                </div>
              ))
            ) : (
              <p>{t.noData}</p>
            )}
            {data.cheques.length > 0 && (
              <>
                <h3>{t.cheques}</h3>
                {data.cheques.map((c: any, n: number) => (
                  <div className="listline" key={n}>
                    <div>
                      <strong>
                        {c.number} · {c.amount} {t.mad}
                      </strong>
                      <small>
                        {c.bank} · {t.due} {dateFR(c.due_at)}
                      </small>
                    </div>
                    <span className="badge">{label(c.status)}</span>
                  </div>
                ))}
              </>
            )}
            <h3>{t.acts}</h3>
            {data.acts.length ? (
              data.acts.map((a: any, n: number) => (
                <div className="listline" key={n}>
                  <div>
                    <strong>{label(a.act_type)}</strong>
                    <small>
                      {dateFR(a.sent_at)}
                      {a.signed_at ? ' · ' + dateFR(a.signed_at) : ''}
                      {a.received_at ? ' · ' + dateFR(a.received_at) : ''}
                    </small>
                  </div>
                  <span className="badge">{a.validated ? '✓' : '…'}</span>
                </div>
              ))
            ) : (
              <p>{t.noData}</p>
            )}
          </section>

          <section className="panel">
            <h3>{t.documents}</h3>
            {data.documents.length ? (
              data.documents.map((d: any) => (
                <details className="notice" key={d.id}>
                  <summary>
                    {documentKindLabel(d.kind, lang)} · {d.reference} · {d.title}
                  </summary>
                  <pre
                    className="documentBody"
                    dir={d.language === 'AR' ? 'rtl' : 'ltr'}
                    lang={d.language === 'AR' ? 'ar' : 'fr'}
                  >
                    {d.body}
                  </pre>
                  <small>SHA-256 · {d.sha256_hash}</small>
                </details>
              ))
            ) : (
              <p>{t.noData}</p>
            )}
          </section>

          <section className="panel">
            <h3>{t.requests}</h3>
            {data.requests.map((r: any) => (
              <div className="listline" key={r.id}>
                <div>
                  <strong>{r.subject}</strong>
                  <small>
                    {label(r.kind)} · {dateFR(r.created_at)} · {r.body}
                  </small>
                  {r.response && (
                    <small>
                      {t.response} : {r.response}
                    </small>
                  )}
                </div>
                <span className="badge">{label(r.status)}</span>
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                void act(async () => {
                  await call({
                    action: 'request',
                    kind: String(form.get('kind') || 'SAV'),
                    subject: String(form.get('subject') || ''),
                    body: String(form.get('body') || ''),
                  })
                  setNotice(t.sent)
                  await load()
                })
              }}
            >
              <h4>{t.newRequest}</h4>
              <label className="control">
                <span>{t.kind}</span>
                <select name="kind" defaultValue="SAV">
                  <option value="SAV">SAV</option>
                  <option value="DOCUMENT">{t.documents}</option>
                  <option value="QUESTION">Question</option>
                  <option value="OTHER">Autre</option>
                </select>
              </label>
              <label className="control">
                <span>{t.subject}</span>
                <input name="subject" required maxLength={160} />
              </label>
              <label className="control">
                <span>{t.message}</span>
                <textarea name="body" required rows={4} maxLength={4000} />
              </label>
              <button className="btn primary" type="submit" disabled={busy}>
                {t.send}
              </button>
            </form>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const value = await call({ action: 'consent', granted: false })
                  setData({ ...value, company: data.company, project: data.project, lot: data.lot, client: data.client, expires_at: data.expires_at, notice_fr: '', notice_ar: '' })
                })
              }
            >
              {t.withdraw}
            </button>
          </section>
        </>
      )}
    </main>
  )
}
