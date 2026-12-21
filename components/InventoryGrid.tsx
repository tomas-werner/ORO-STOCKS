'use client'
// Regroupement adapté de PropDesk, ProjectDetail.tsx, d2c83298.
// MIT © 2026 Balaji S. Licence intégrale dans licences/propdesk.txt.
import { useMemo } from 'react'
import { useApp } from './context'
import { stat, type Row } from '../lib/model'
import { label, norm, money } from '../lib/shared'
export function groupStock(rows: Row[], building?: string, floorKey?: string) {
  const byBlock = new Map<string, Map<string, Row[]>>()
  for (const row of rows) {
    const values = row.u.custom_data
    const block = row.p.name + (building && values[building] ? ' · Bât. ' + values[building] : '')
    const floor = floorKey ? String(values[floorKey] ?? '') : ''
    if (!byBlock.has(block)) byBlock.set(block, new Map())
    const floors = byBlock.get(block)!
    if (!floors.has(floor)) floors.set(floor, [])
    floors.get(floor)!.push(row)
  }
  const rank = (s: string) => (s === '' ? -Infinity : Number(s))
  return [...byBlock.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'fr', { numeric: true }))
    .map(([block, floors]) => ({
      block,
      floors: [...floors.entries()].sort(
        ([a], [b]) => rank(b) - rank(a) || b.localeCompare(a, 'fr', { numeric: true }),
      ),
    }))
}
export default function InventoryGrid({ items }: { items: Row[] }) {
  const { data, open } = useApp()
  const field = (names: string[]) =>
    data.fields.find((f) => f.entity_type === 'units' && !f.is_archived && names.includes(norm(f.label)))
      ?.field_key
  const block = field(['batiment', 'bloc', 'immeuble']),
    floor = field(['etage', 'niveau'])
  const grid = useMemo(() => groupStock(items, block, floor), [items, block, floor])
  return (
    <div className="buildinggrid">
      {!items.length && <p className="empty">Aucun lot avec ces critères.</p>}
      {grid.map((group) => (
        <section key={group.block}>
          <h2>{group.block}</h2>
          {group.floors.map(([level, units]) => (
            <div className="floorrow" key={level}>
              {floor && <b>{level === '0' ? 'RDC' : level ? 'Étage ' + level : 'Sans étage'}</b>}
              <div className="tilegrid">
                {units.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => open('detail', r)}
                    className={'badge tile ' + stat(r.u)}
                    title={r.u.kind + ' · ' + money(r.u.base_price)}
                  >
                    <strong>{r.u.lot_code}</strong>
                    <span>{label(stat(r.u))}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
