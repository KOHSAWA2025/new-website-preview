import { icons } from '@/lib/icons'
import type { Metadata } from 'next'
import { osnoteCopy, osnoteLocales, type OsNoteLocale } from '@/osnote/copy'
import { OsNotePage } from '@/osnote/OsNotePage'
import { SITE_URL } from '@/lib/i18n'
type Props = { params: Promise<{ lang: string }> }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = (await params).lang as OsNoteLocale
  return { title: `${osnoteCopy[lang].privacyTitle} | Os‘Note`, icons, alternates: { canonical: `${SITE_URL}/osnote/${lang}/privacy`, languages: Object.fromEntries(osnoteLocales.map((l) => [l, `${SITE_URL}/osnote/${l}/privacy`])) } }
}
export default async function Page({ params }: Props) { return <OsNotePage kind="privacy" lang={(await params).lang as OsNoteLocale} /> }
