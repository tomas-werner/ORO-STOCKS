'use client'
import { useState, useMemo, useEffect } from 'react'
import {
  useReactTable,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import InventoryGrid from './InventoryGrid'
import {
  LayoutGrid,
  Table2,
  Search,
  Columns3,
  FileDown,
  Download,
  ChevronRight,
  ChevronLeft,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileText,
  ShieldCheck,
} from 'lucide-react'
import { useApp, downloadBlob } from './context'
import { useMediaQuery } from './use-media-query'
import { stepsFor, Financial } from './Home'
import { columns, display, stat, type Grid, type Row, type Column } from '../lib/model'
import { norm, label, money, fmt } from '../lib/shared'
function Cell({ r, c }: { r: Row; c: Column }) {
  const value = display(c, r),
    { pdf, preview, open } = useApp()
  if (value === '' || value === null || value === undefined || (typeof value === 'string' && !value.trim()))
    return (
      <span className="nd" title="Non disponible / non renseigné">
        nd
      </span>
    )
  if (c.format === 'status') return <span className={'badge ' + String(c.get(r))}>{value}</span>
  if (c.format === 'pdf')
    return (
      <button
        title="Consulter le PDF"
        className="iconbtn pdf"
        onClick={(e) => {
          e.stopPropagation()
          if (preview) open('detail', r)
          else pdf(r.a!.id)
        }}
      >
        <FileText />
      </button>
    )
  if (c.format === 'hash')
    return (
      <span title={String(value)} className="badge received">
        <ShieldCheck size={15} />
        SHA-256 vérifié
      </span>
    )
  if (c.format === 'age') return <span className={r.late ? 'badge late' : ''}>{value} j</span>
  if (c.format === 'money') return <b>{money(value)}</b>
  if (c.format === 'area') return <>{fmt(value)} m²</>
  return c.id === 'lot' ? <strong className="lot">{value}</strong> : <>{value}</>
}
export default function TableView({ grid }: { grid: Grid }) {
  const { data, rows, filter, setFilter, hidden, setHidden, role, preview, open, notify, send } =
    useApp()
  const [matrix, showMatrix] = useState(false)
  const [search, query] = useState(''),
    [mortgage, setMortgage] = useState('all'),
    [sort, sorting] = useState<SortingState>([])
  const compact = useMediaQuery('(max-width: 700px)')
  const cols = useMemo(() => columns(data, grid), [data, grid])
  const definitions = useMemo<ColumnDef<Row>[]>(
    () =>
      cols.map((c) => ({
        id: c.id,
        header: c.title,
        accessorFn: (r) => c.get(r),
        cell: (ctx) => <Cell c={c} r={ctx.row.original} />,
      })),
    [cols],
  )
  const list = useMemo(
    () =>
      rows[grid].filter((r) => {
        if (
          grid === 'deals' &&
          filter !== 'all' &&
          (filter === 'late'
            ? !r.late
            : filter === 'CANCELLED'
              ? r.d?.status !== 'CANCELLED'
              : r.state !== filter || r.d?.status === 'CANCELLED')
        )
          return false
        if (
          grid === 'units' &&
          filter !== 'all' &&
          (filter === 'risk'
            ? !['REQUESTED', 'MORTGAGED'].includes(r.u.mortgage_status)
            : stat(r.u) !== filter)
        )
          return false
        if (grid === 'units' && mortgage !== 'all' && r.u.mortgage_status !== mortgage) return false
        if (grid === 'vault' && filter !== 'all' && r.a?.act_type !== filter) return false
        if (
          grid === 'finance' &&
          filter !== 'all' &&
          (filter === 'due' ? !r.balance : filter === 'cancel' ? r.d?.status !== 'CANCELLED' : !r.escrow)
        )
          return false
        return (
          !search ||
          norm(
            [
              r.p.name,
              r.u.lot_code,
              r.client,
              r.notary,
              r.u.tf_individuel,
              r.a?.ref_number,
              ...cols.map((c) => display(c, r)),
            ].join(' '),
          ).includes(norm(search))
        )
      }),
    [rows, grid, search, filter, mortgage, cols],
  )
  const table = useReactTable({
    data: list,
    columns: definitions,
    getRowId: (r) => r.id,
    state: { sorting: sort, columnVisibility: Object.fromEntries(hidden.map((k) => [k, false])) },
    onSortingChange: sorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize: compact ? 8 : 12 } },
    autoResetPageIndex: false,
  })
  const total = table.getPageCount(),
    index = table.getState().pagination.pageIndex
  useEffect(() => {
    if (index >= total && index > 0) table.setPageIndex(Math.max(0, total - 1))
  }, [index, total, table])
  const update = (s: string) => {
    setFilter(s)
    table.setPageIndex(0)
  }
  async function output(format: 'xlsx' | 'csv') {
    const visible = cols.filter((c) => !hidden.includes(c.id)),
      ordered = table.getSortedRowModel().rows.map((r) => r.original)
    try {
      let blob: Blob
      if (preview) {
        const matrix = [
          visible.map((c) => c.title),
          ...ordered.map((r) => visible.map((c) => display(c, r))),
        ]
        blob = new Blob(
          [
            '\uFEFF' +
              matrix
                .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(';'))
                .join('\r\n'),
          ],
          { type: 'text/csv' },
        )
      } else
        blob = await (
          await send('export', { grid, format, hidden, ids: ordered.map((r) => r.id) })
        ).blob()
      downloadBlob(blob, 'ORO-STOCKS-' + grid + '.' + format)
    } catch (e) {
      notify((e as Error).message, true)
    }
  }
  const customs = data.views.filter((v) => v.entity_type === grid)
  return (
    <div className="gridview">
      {grid === 'finance' && <Financial />}
      {grid === 'deals' && (
        <div className="chips">
          {[
            { key: 'all', title: 'Tous' },
            ...stepsFor(data.settings.notary_reminder_days),
            { key: 'DRAFT', title: 'Brouillons' },
            { key: 'CANCELLED', title: 'Résiliés' },
          ].map(({ key, title }) => (
            <button key={key} className={filter === key ? 'on' : ''} onClick={() => update(key)}>
              {title}
              <b>
                {
                  rows.deals.filter(
                    (r) =>
                      key === 'all' ||
                      (key === 'late'
                        ? r.late
                        : key === 'CANCELLED'
                          ? r.d?.status === 'CANCELLED'
                          : r.state === key && r.d?.status !== 'CANCELLED'),
                  ).length
                }
              </b>
            </button>
          ))}
        </div>
      )}
      <div className="panel tableBox">
        <div className="toolbar">
          {grid === 'units' && (
            <button className="btn" aria-pressed={matrix} onClick={() => showMatrix(!matrix)}>
              {matrix ? (
                <>
                  <Table2 />
                  Tableau
                </>
              ) : (
                <>
                  <LayoutGrid />
                  Grille
                </>
              )}
            </button>
          )}
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Rechercher"
              placeholder={grid === 'units' ? 'Lot, projet, titre foncier…' : 'Lot, acquéreur, notaire…'}
              value={search}
              onChange={(e) => {
                query(e.target.value)
                table.setPageIndex(0)
              }}
            />
          </label>
          {grid === 'units' && (
            <>
              <select aria-label="Statut du lot" value={filter} onChange={(e) => update(e.target.value)}>
                <option value="all">Tous les statuts</option>
                {['AVAILABLE', 'reserved', 'COMPROMIS', 'SOLD', 'CLOSED'].map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
                <option value="risk">Mainlevées à suivre</option>
              </select>
              <select
                aria-label="Hypothèque"
                value={mortgage}
                onChange={(e) => {
                  setMortgage(e.target.value)
                  table.setPageIndex(0)
                }}
              >
                <option value="all">Hypothèques</option>
                {['FREE', 'MORTGAGED', 'REQUESTED', 'RELEASED'].map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </>
          )}
          {grid === 'vault' && (
            <select aria-label="Acte" value={filter} onChange={(e) => update(e.target.value)}>
              <option value="all">Tous les actes</option>
              {['COMPROMIS', 'ACTE_VENTE', 'EXPEDITION', 'RESILIATION'].map((k) => (
                <option value={k} key={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          )}
          {grid === 'finance' && (
            <select aria-label="Situation" value={filter} onChange={(e) => update(e.target.value)}>
              <option value="all">Tous les dossiers</option>
              <option value="due">Soldes à recouvrer</option>
              <option value="escrow">En séquestre</option>
              <option value="cancel">Résiliations</option>
            </select>
          )}
          <div className="flex-1" />
          {customs.length > 0 && (
            <select
              aria-label="Vues enregistrées"
              value=""
              onChange={(e) => setHidden(customs.find((v) => v.id === e.target.value)?.hidden || [])}
            >
              <option value="" disabled>
                Mes vues
              </option>
              <option value="all">Tout afficher</option>
              {customs.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          <button className="btn" onClick={() => open('columns')}>
            <Columns3 />
            Colonnes & Vues
          </button>
          {role !== 'COMMERCIAL' && (
            <>
              <button className="btn" onClick={() => output('csv')}>
                <Download />
                CSV
              </button>
              {!preview && (
                <button className="btn" onClick={() => output('xlsx')}>
                  <FileDown />
                  Excel
                </button>
              )}
            </>
          )}
        </div>
        {matrix ? (
          <InventoryGrid items={list} />
        ) : (
          <>
            <div className="scrolltable">
              <table>
                <thead>
                  {table.getHeaderGroups().map((group) => (
                    <tr key={group.id}>
                      {group.headers.map((h) => (
                        <th key={h.id}>
                          <button onClick={h.column.getToggleSortingHandler()}>
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {h.column.getIsSorted() === 'asc' ? (
                              <ArrowUp />
                            ) : h.column.getIsSorted() === 'desc' ? (
                              <ArrowDown />
                            ) : (
                              <ArrowUpDown />
                            )}
                          </button>
                        </th>
                      ))}
                      <th />
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((r) => (
                    <tr
                      key={r.id}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.target === e.currentTarget) open('detail', r.original)
                      }}
                      onClick={() => open('detail', r.original)}
                    >
                      {r.getVisibleCells().map((c) => (
                        <td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                      ))}
                      <td>
                        <ChevronRight size={16} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!table.getRowModel().rows.length && (
                <div className="empty">
                  Aucun élément.{' '}
                  <button
                    className="link"
                    onClick={() => {
                      query('')
                      update('all')
                      setMortgage('all')
                    }}
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              )}
            </div>
            <div className="tablefoot">
              <span>
                {list.length} élément{list.length !== 1 ? 's' : ''}
              </span>
              <div className="actions">
                <button
                  aria-label="Précédent"
                  className="btn"
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => table.previousPage()}
                >
                  <ChevronLeft />
                </button>
                <span>
                  Page {index + 1} sur {total || 1}
                </span>
                <button
                  aria-label="Suivant"
                  className="btn"
                  disabled={!table.getCanNextPage()}
                  onClick={() => table.nextPage()}
                >
                  <ChevronRight />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      {grid === 'finance' && (
        <p className="footnote">
          Les totaux excluent les dossiers résiliés. Le solde dû déduit les versements reçus et les fonds
          encore en séquestre. Les montants sont en dirhams.
        </p>
      )}
    </div>
  )
}
