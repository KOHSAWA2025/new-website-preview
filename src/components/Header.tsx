'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { Locale } from '@/lib/i18n'
import { Logo } from './Logo'

type Props = { locale: Locale; brand: string; nav: Record<string, string>; divisions: { key: string; name: string; line: string }[] }

export function Header({ locale, brand, nav, divisions }: Props) {
  const path = usePathname()
  const [menu, setMenu] = useState(false)
  const [mega, setMega] = useState(false)
  const [seen, setSeen] = useState(path)
  const box = useRef<HTMLElement>(null)
  if (seen !== path) { setSeen(path); setMenu(false); setMega(false) }

  useEffect(() => {
    if (!mega && !menu) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMega(false); setMenu(false) } }
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) { setMega(false); setMenu(false) } }
    addEventListener('keydown', key); addEventListener('pointerdown', out)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', out) }
  }, [mega, menu])

  const other: Locale = locale === 'en' ? 'ja' : 'en'
  const link = (href: string, text: string) => {
    const full = `/${locale}${href}`
    return <Link href={full} aria-current={path === full || path.startsWith(`${full}/`) ? 'page' : undefined}>{text}</Link>
  }
  return (
    <header className="site-head" ref={box}>
      <div className="wrap">
        <Link className="mark" href={`/${locale}`} aria-label={nav.home}><Logo label={brand} /></Link>
        <button className="burger" type="button" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu(!menu)}>{menu ? nav.close : nav.menu}</button>
        <nav id="nav" className={menu ? 'nav open' : 'nav'}>
          <button type="button" aria-expanded={mega} aria-controls="mega" onClick={() => setMega(!mega)}>{nav.business}<i className="chev" aria-hidden /></button>
          {mega ? (
            <div className="mega" id="mega"><div className="wrap"><ul>
              {divisions.map((d) => <li key={d.key}><Link href={`/${locale}/${d.key}`}><div><strong>{d.name}</strong><span>{d.line}</span></div></Link></li>)}
            </ul></div></div>
          ) : null}
          {link('/engine', nav.engine)}
          {link('/products', nav.products)}
          {link('/company', nav.company)}
          {link('/contact', nav.contact)}
          <a className="lang" lang={other} hrefLang={other} href={path.replace(/^\/(en|ja)/, `/${other}`)} onClick={() => { document.cookie = `oslab.locale=${other};path=/;max-age=31536000;samesite=lax` }}>{nav.language}</a>
        </nav>
      </div>
    </header>
  )
}
