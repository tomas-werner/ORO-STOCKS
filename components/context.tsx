'use client'
import React, { createContext, useContext } from 'react'
import type { Data } from '../lib/server/read'
import type { Row, Page, Grid, dataRows } from '../lib/model'
import type { Locale } from '../lib/i18n'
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
  locale: Locale
  setLocale: (locale: Locale) => void
  hidden: string[]
  setHidden: (value: string[]) => void
}
export const Context = createContext<Store>(null!)
export const useApp = () => useContext(Context)
export function Logo() {
  return (
    <div className="brand">
      <svg width="32" height="45" viewBox="0 0 100 140" aria-hidden="true">
        <path d="M48 1 4 28 20 38 48 20Z" fill="#EFDA8E" />
        <path d="M52 1 96 28 80 38 52 20Z" fill="#E7C471" />
        <path d="M2 32 18 42 18 98 2 108Z" fill="#D9B55D" />
        <path d="M98 32 82 42 82 98 98 108Z" fill="#BE9139" />
        <path d="M4 112 20 102 48 120 48 139Z" fill="#B48732" />
        <path d="M96 112 80 102 52 120 52 139Z" fill="#C9A34E" />
        <path d="M22 42 50 24 78 42 66 50 50 40 34 50Z" fill="#D9B860" />
        <path d="M22 46 32 53 32 87 22 94Z" fill="#E6C87B" />
        <path d="M78 46 68 53 68 87 78 94Z" fill="#D2A94E" />
        <path d="M22 98 34 90 50 100 66 90 78 98 50 116Z" fill="#DCBB68" />
      </svg>
      <span>ORO-STOCKS</span>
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
