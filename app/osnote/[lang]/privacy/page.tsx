/* eslint-disable react-refresh/only-export-components */

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { osnoteCopy, osnoteLocales, type OsNoteLocale } from '../../../../src/content/osnote'
import { OsNotePage } from '../../../../src/views/OsNote'

type Props = { params: Promise<{ lang: string }> }

const find = (lang: string): OsNoteLocale | undefined => osnoteLocales.find((l) => l === lang)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = find((await params).lang)
  return lang ? { title: `${osnoteCopy[lang].privacyTitle} | Os‘Note` } : {}
}

export default async function Page({ params }: Props) {
  const lang = find((await params).lang)
  if (!lang) notFound()
  return <OsNotePage kind="privacy" lang={lang} />
}
