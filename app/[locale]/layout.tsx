import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '@/globals.css'
import { Frame } from '@/components/Frame'
import { site } from '@/lib/content'
import { fontClass } from '@/lib/fonts'
import { locales, SITE_URL } from '@/lib/i18n'
import { getLocale } from '@/lib/page'

type Props = { children: ReactNode; params: Promise<{ locale: string }> }
export const generateStaticParams = () => locales.map((locale) => ({ locale }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = site(await getLocale(params))
  return { metadataBase: new URL(SITE_URL), title: { template: `%s | ${s.brand}`, default: s.brand }, description: s.meta.description, icons: { icon: '/favicon.svg', apple: '/apple-touch-icon.png' } }
}

export default async function Layout({ children, params }: Props) {
  const locale = await getLocale(params), s = site(locale)
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: s.brand, legalName: s.companyName, url: SITE_URL, logo: `${SITE_URL}/apple-touch-icon.png`, email: s.email, telephone: '+81-6-7777-3966', address: s.address, slogan: s.slogan }
  return (
    <html lang={locale} className={fontClass}>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(org).replace(/</g, '\\u003c') }} />
        <Frame locale={locale}>{children}</Frame>
      </body>
    </html>
  )
}
