import type { ReactNode } from 'react'
import '@/globals.css'
import { Frame } from '@/components/Frame'
import { fontClass } from '@/lib/fonts'
import { cookieLocale } from '@/osnote/locale'
export default async function Layout({ children }: { children: ReactNode }) {
  const l = await cookieLocale()
  return <html lang={l} className={fontClass}><body><Frame locale={l} fixedHome>{children}</Frame></body></html>
}
