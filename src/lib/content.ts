import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { load } from 'js-yaml'
import type { DivisionKey, Locale } from './i18n'

/*
 * All texts live in content/*.yaml, written as "English || Japanese".
 * This module is the only place that knows where content comes from. To move to a CMS, replace `read`.
 */
const cache = new Map<string, unknown>()

function read(name: string): unknown {
  const hit = cache.get(name)
  if (hit && process.env.NODE_ENV === 'production') return hit
  const data = load(fs.readFileSync(path.join(process.cwd(), 'content', `${name}.yaml`), 'utf8'))
  cache.set(name, data)
  return data
}

function pick(v: unknown, locale: Locale): unknown {
  if (typeof v === 'string') {
    const i = v.indexOf(' || ')
    return i < 0 ? v : locale === 'en' ? v.slice(0, i) : v.slice(i + 4)
  }
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (Array.isArray(v)) return v.map((x) => pick(x, locale))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pick(x, locale)]))
  return v
}

export function content<T>(name: string, locale: Locale): T {
  return pick(read(name), locale) as T
}

export type Meta = { title: string; description: string }
export type Item = { title: string; text: string }
export type Cta = { title: string; text: string; link: string }

export type Site = {
  appStoreName: { title: string; text: string }
  brand: string; slogan: string; companyName: string; address: string; phone: string; email: string; poweredBy: string
  meta: { description: string }
  nav: Record<'business' | 'engine' | 'products' | 'company' | 'contact' | 'menu' | 'close' | 'skip' | 'home' | 'language', string>
  footer: Record<'statement' | 'applications' | 'cloudLab' | 'membership' | 'legalTitle' | 'privacy' | 'legal' | 'commerce' | 'osnotePrivacy' | 'osnoteSupport', string>
  divisions: { key: DivisionKey; name: string; short: string; line: string; graphic: string }[]
  ui: Record<'explore' | 'division' | 'openAll' | 'closeAll' | 'planned' | 'illustration' | 'notFoundTitle' | 'notFoundText' | 'backHome' | 'relatedDivision', string>
}
export const site = (locale: Locale) => content<Site>('site', locale)
