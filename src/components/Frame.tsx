import Link from 'next/link'
import type { ReactNode } from 'react'
import { site } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { Header } from './Header'
import { Logo } from './Logo'

/** Header, main area and footer shared by every page, including the Os' Note legal pages. */
export function Frame({ locale, children, fixedHome }: { locale: Locale; children: ReactNode; fixedHome?: boolean }) {
  const s = site(locale), f = s.footer, l = (p: string) => `/${locale}${p}`
  return (
    <>
      <a className="skip" href="#main">{s.nav.skip}</a>
      {fixedHome ? <header className="site-head"><div className="wrap"><Link className="mark" href={l('')}><Logo label={s.brand} /></Link></div></header> : <Header locale={locale} brand={s.brand} nav={s.nav} divisions={s.divisions} />}
      <main id="main">{children}</main>
      <footer className="site-foot">
        <div className="wrap">
          <div className="foot-top">
            <div><Link className="mark" href={l('')}><Logo label={s.brand} light /></Link><p className="st">{f.statement}</p></div>
            <div><h2>{s.nav.business}</h2><ul>{s.divisions.map((d) => <li key={d.key}><Link href={l(`/${d.key}`)}>{d.name}</Link></li>)}</ul></div>
            <div><h2>{s.brand}</h2><ul>
              <li><Link href={l('/engine')}>{s.nav.engine}</Link></li><li><Link href={l('/products')}>{s.nav.products}</Link></li><li><Link href={l('/company')}>{s.nav.company}</Link></li><li><Link href={l('/contact')}>{s.nav.contact}</Link></li>
            </ul></div>
            <div><h2>{f.applications}</h2><ul><li><Link href={l('/cloud-lab/request')}>{f.cloudLab}</Link></li><li><Link href={l('/precision-health/apply')}>{f.membership}</Link></li></ul>
              <h2 style={{ marginTop: 22 }}>{f.legalTitle}</h2><ul><li><Link href={l('/privacy')}>{f.privacy}</Link></li><li><Link href={l('/legal')}>{f.legal}</Link></li><li><Link href={l('/commercial-transactions')}>{f.commerce}</Link></li><li><a href={`/osnote/${locale}/privacy`}>{f.osnotePrivacy}</a></li><li><a href={`/osnote/${locale}/support`}>{f.osnoteSupport}</a></li></ul></div>
          </div>
          <div className="foot-end"><p>{s.companyName}</p><p>{s.address}</p><p>{s.slogan} {s.poweredBy}</p></div>
        </div>
      </footer>
    </>
  )
}
