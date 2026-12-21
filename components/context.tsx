'use client'
import React, { createContext, useContext } from 'react'
import type { Data } from '../lib/server/read'
import type { Row, Page, Grid, dataRows } from '../lib/model'
export type Dialog = { kind: string; row?: Row; id?: string; entity?: string }
export type Store = {
  failure?: string
  data: Data
  role: string
  rows: ReturnType<typeof dataRows>
  page: Page
  project: string
  preview: boolean
  busy: boolean
  go: (page: Page, filter?: string) => void
  open: (kind: string, row?: Row, id?: string, entity?: string) => void
  close: () => void
  save: (payload: Record<string, unknown>, message?: string) => Promise<void>
  send: (path: string, body: unknown) => Promise<Response>
  run: (fn: () => Promise<unknown>, message?: string) => Promise<void>
  notify: (msg: string, error?: boolean) => void
  pdf: (id: string, download?: boolean) => Promise<void>
  filter: string
  setFilter: (s: string) => void
  hidden: string[]
  setHidden: (value: string[]) => void
}
export const Context = createContext<Store>(null!)
export const useApp = () => useContext(Context)
export function Logo() {
  return (
    <div className="brand">
      <svg width="35" height="35" viewBox="0 0 38 38" fill="none" aria-hidden="true">
        <rect width="38" height="38" rx="10" fill="#087668" />
        <path
          d="M7.5 29V14L18 8.5V29h-3.6V14.6l-3.3 1.8V29zM21 29V5.8l10 5.4V29h-3.6V13.3l-2.8-1.6V29z"
          fill="white"
        />
      </svg>
      <span>
        ORO <span>STOCKS</span>
      </span>
    </div>
  )
}
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    el = document.createElement('a')
  el.href = url
  el.download = name
  document.body.append(el)
  el.click()
  el.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export const initials = (s: string) =>
  s
    .trim()
    .split(' ')
    .map((x) => x[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
export const headings: Record<Page, string> = {
  home: 'Cockpit',
  units: 'Stock & Lots',
  deals: 'Dossiers & Actes',
  vault: 'Coffre Notaire',
  finance: 'Finance & TVA',
  settings: 'Paramètres',
}
export const gridNames: Grid[] = ['units', 'deals', 'vault', 'finance']
