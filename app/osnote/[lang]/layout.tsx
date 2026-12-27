import type { ReactNode } from 'react'
import '@/globals.css'
import { Frame } from '@/components/Frame'
import { fontClass } from '@/lib/fonts'
import { osnoteLocales } from '@/osnote/copy'
export const dynamicParams = false
export const generateStaticParams = () => osnoteLocales.map((lang) => ({ lang }))
export default async function Layout({ children, params }: { children: ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params
  return <html lang={lang} className={fontClass}><body><Frame locale={lang === 'ja' ? 'ja' : 'en'} fixedHome>{children}</Frame></body></html>
}
