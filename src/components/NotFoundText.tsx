'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
type T = { title: string; text: string; link: string }
export function NotFoundText({ en, ja }: { en: T; ja: T }) {
  const l = usePathname().startsWith('/ja') ? 'ja' : 'en', t = l === 'ja' ? ja : en
  return <section className="hero dark"><div className="wrap"><div className="hero-text"><h1>{t.title}</h1><p className="lead">{t.text}</p><div className="btns"><Link className="btn" href={`/${l}`}>{t.link}</Link></div></div></div></section>
}
