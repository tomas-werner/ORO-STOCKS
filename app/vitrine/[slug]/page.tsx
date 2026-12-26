import { notFound } from 'next/navigation'
import { publicShowcase } from '../../../lib/server/commercial'
import { Fault, money } from '../../../lib/shared'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false, follow: false } }

// Vitrine publique P3 : seuls les lots publiés par la société paraissent,
// prix seulement si son opt-in prix est activé. Slug inconnu ou vitrine
// fermée : même 404.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  let showcase: Awaited<ReturnType<typeof publicShowcase>>
  try {
    showcase = await publicShowcase(slug)
  } catch (e) {
    if (e instanceof Fault && e.status === 404) notFound()
    throw e
  }
  return (
    <main className="login">
      <section className="panel">
        <h1>{showcase.company}</h1>
        <p className="notice">{showcase.notice}</p>
        {showcase.units.length === 0 && <p className="empty">Aucun lot publié pour le moment.</p>}
        {showcase.units.map((unit) => (
          <div className="listline" key={unit.project + ':' + unit.lot}>
            <div>
              <strong>
                {unit.label} · {unit.kind}
              </strong>
              <small>
                {unit.project} · {unit.city} · {unit.area_m2} m² · {unit.availability}
                {unit.price_mad ? ' · ' + money(unit.price_mad) : ''}
              </small>
            </div>
            <span className="badge">{unit.availability}</span>
          </div>
        ))}
      </section>
    </main>
  )
}
