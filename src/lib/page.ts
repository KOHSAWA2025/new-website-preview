import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import type { Meta } from './content'
import { isLocale, SITE_URL, type Locale } from './i18n'

export type PageProps = { params: Promise<{ locale: string }> }
export async function getLocale(params: Promise<{ locale: string }>): Promise<Locale> {
  const { locale } = await params
  if (!isLocale(locale)) notFound()
  return locale
}
/** Title, description, canonical address and language alternatives of one page. */
export function pageMeta(locale: Locale, path: string, meta: Meta, absoluteTitle = false): Metadata {
  const url = (l: string) => `${SITE_URL}/${l}${path}`
  return {
    title: absoluteTitle ? { absolute: meta.title } : meta.title,
    description: meta.description,
    alternates: { canonical: url(locale), languages: { en: url('en'), ja: url('ja'), 'x-default': url('en') } },
    openGraph: { title: meta.title, description: meta.description, url: url(locale), siteName: "Os' LAB", type: 'website', locale: locale === 'ja' ? 'ja_JP' : 'en_US', images: [{ url: '/og.png', width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image' },
  }
}
