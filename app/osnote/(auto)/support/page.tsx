import type { Metadata } from 'next'
import { osnoteCopy } from '@/osnote/copy'
import { cookieLocale } from '@/osnote/locale'
import { OsNotePage } from '@/osnote/OsNotePage'
export async function generateMetadata(): Promise<Metadata> { return { title: `${osnoteCopy[await cookieLocale()].supportTitle} | Os‘Note`, icons: { icon: '/favicon.svg' } } }
export default async function Page() { return <OsNotePage kind="support" lang={await cookieLocale()} /> }
