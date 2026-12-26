'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Building2, FolderOpen, User, Layers3, FileText, CornerDownLeft } from 'lucide-react'
import { useApp, headings } from './context'
import { dataRows, stat, type Page, type Row } from '../lib/model'
import { norm, label } from '../lib/shared'

type Item = {
  id: string
  group: string
  title: string
  sub: string
  haystack: string
  run: () => void
}

/**
 * Palette de recherche globale (Ctrl+K / Cmd+K).
 * Cherche uniquement dans les données déjà chargées dans le navigateur
 * (aucun appel réseau) : programmes, lots, dossiers, clients, actes et
 * navigation. Les catégories suivent les espaces autorisés pour le rôle ;
 * les données elles-mêmes sont déjà filtrées côté serveur.
 */
export default function CommandPalette({
  pages,
  onClose,
  onProject,
}: {
  pages: Page[]
  onClose: () => void
  onProject: (id: string) => void
}) {
  const { data, go, open } = useApp()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Focus accessible : champ focalisé à l'ouverture, focus restauré à la fermeture.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    inputRef.current?.focus()
    return () => previous?.focus?.()
  }, [])

  const items = useMemo<Item[]>(() => {
    // Lignes non filtrées par le programme sélectionné : la recherche est globale.
    const all = dataRows(data)
    const out: Item[] = []
    const detail = (page: Page, row: Row) => () => {
      go(page)
      open('detail', row)
      onClose()
    }
    for (const p of pages)
      out.push({
        id: 'page:' + p,
        group: 'Navigation',
        title: headings[p],
        sub: 'Ouvrir cet espace',
        haystack: norm(headings[p] + ' espace navigation'),
        run: () => {
          go(p)
          onClose()
        },
      })
    for (const p of data.projects)
      out.push({
        id: 'project:' + p.id,
        group: 'Programmes',
        title: p.name,
        sub: [p.city, p.tf_mere ? 'TF mère ' + p.tf_mere : ''].filter(Boolean).join(' · ') || 'Programme',
        haystack: norm([p.name, p.city || '', p.tf_mere || ''].join(' ')),
        run: () => {
          onProject(p.id)
          go('units')
          onClose()
        },
      })
    for (const r of all.units)
      out.push({
        id: 'unit:' + r.id,
        group: 'Lots',
        title: r.u.lot_code,
        sub: [r.p.name, label(stat(r.u)), r.u.tf_individuel ? 'TF ' + r.u.tf_individuel : '']
          .filter(Boolean)
          .join(' · '),
        haystack: norm(
          [r.u.lot_code, r.p.name, r.u.tf_individuel || '', r.u.kind || '', label(stat(r.u))].join(' '),
        ),
        run: detail('units', r),
      })
    if (pages.includes('deals')) {
      for (const r of all.deals)
        out.push({
          id: 'deal:' + r.id,
          group: 'Dossiers',
          title: r.client || r.u.lot_code,
          sub: [r.u.lot_code, r.p.name, r.notary, r.d ? label(r.d.status) : '']
            .filter(Boolean)
            .join(' · '),
          haystack: norm(
            [r.client, r.u.lot_code, r.p.name, r.notary, r.u.tf_individuel || ''].join(' '),
          ),
          run: detail('deals', r),
        })
      for (const c of data.clients) {
        const row = all.deals.find((r) => r.d?.client_id === c.id)
        out.push({
          id: 'client:' + c.id,
          group: 'Clients',
          title: c.name,
          sub:
            [c.email || '', c.phone || '', row ? 'Lot ' + row.u.lot_code : '']
              .filter(Boolean)
              .join(' · ') || 'Acquéreur',
          haystack: norm([c.name, c.email || '', c.phone || ''].join(' ')),
          run: row
            ? detail('deals', row)
            : () => {
                go('deals')
                onClose()
              },
        })
      }
    }
    if (pages.includes('vault'))
      for (const r of all.vault)
        out.push({
          id: 'act:' + r.id,
          group: 'Actes',
          title: r.a?.ref_number || r.u.lot_code,
          sub: [r.a ? label(r.a.act_type) : '', r.u.lot_code, r.client, r.notary]
            .filter(Boolean)
            .join(' · '),
          haystack: norm(
            [r.a?.ref_number || '', r.u.lot_code, r.client, r.notary, r.p.name].join(' '),
          ),
          run: detail('vault', r),
        })
    return out
  }, [data, pages, go, open, onClose, onProject])

  const results = useMemo(() => {
    const q = norm(query)
    if (!q) return items.filter((i) => i.group === 'Navigation' || i.group === 'Programmes').slice(0, 14)
    const terms = q.split(/\s+/)
    const scored = items
      .map((i) => {
        if (!terms.every((t) => i.haystack.includes(t))) return null
        const title = norm(i.title)
        const score = title.startsWith(q) ? 0 : title.includes(q) ? 1 : 2
        return { i, score }
      })
      .filter((x): x is { i: Item; score: number } => !!x)
      .sort((a, b) => a.score - b.score)
    // Plafond par groupe pour garder la palette lisible.
    const perGroup = new Map<string, number>()
    return scored
      .filter(({ i }) => {
        const n = (perGroup.get(i.group) || 0) + 1
        perGroup.set(i.group, n)
        return n <= 6
      })
      .slice(0, 30)
      .map(({ i }) => i)
  }, [items, query])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, results])

  const icons: Record<string, typeof Search> = {
    Navigation: Layers3,
    Programmes: Building2,
    Lots: Building2,
    Dossiers: FolderOpen,
    Clients: User,
    Actes: FileText,
  }
  let lastGroup = ''
  return (
    <div
      className="paletteVeil"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Recherche globale">
        <div className="paletteHead">
          <Search size={18} aria-hidden />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[active] ? 'palette-' + results[active].id : undefined}
            aria-label="Rechercher un lot, un client, un dossier, un programme"
            placeholder="Lot, client, dossier, programme, acte…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.max(0, Math.min(a + 1, results.length - 1)))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                results[active]?.run()
              }
            }}
          />
          <kbd>Échap</kbd>
        </div>
        <div className="paletteList" id="palette-list" role="listbox" ref={listRef}>
          {results.map((item, index) => {
            const Icon = icons[item.group] || Search
            const head = item.group !== lastGroup
            lastGroup = item.group
            return (
              <div key={item.id}>
                {head && <div className="paletteGroup">{item.group}</div>}
                <button
                  id={'palette-' + item.id}
                  role="option"
                  aria-selected={index === active}
                  data-active={index === active}
                  className={'paletteItem' + (index === active ? ' active' : '')}
                  onMouseEnter={() => setActive(index)}
                  onClick={item.run}
                >
                  <Icon size={17} aria-hidden />
                  <span className="paletteText">
                    <strong>{item.title}</strong>
                    <small>{item.sub}</small>
                  </span>
                  {index === active && <CornerDownLeft size={15} aria-hidden />}
                </button>
              </div>
            )
          })}
          {!results.length && (
            <p className="paletteEmpty">
              Aucun résultat pour « {query} » dans les données chargées.
            </p>
          )}
        </div>
        <div className="paletteFoot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> naviguer
          </span>
          <span>
            <kbd>Entrée</kbd> ouvrir
          </span>
          <span>
            <kbd>Ctrl</kbd>+<kbd>K</kbd> recherche globale
          </span>
        </div>
      </div>
    </div>
  )
}
