import { content, site, type Meta } from '@/lib/content'
import type { Locale } from '@/lib/i18n'
import { pricing } from '@/lib/pricing'
export type Doc = { meta: Meta; title: string; lead: string; sections: { title: string; text: string[]; links?: { href: string; label: string }[] }[] }
export type LegalContent = { updated: string; updatedLabel: string; privacy: Doc; legal: Doc; commerce: Doc }
export function LegalDoc({ locale, name }: { locale: Locale; name: 'privacy' | 'legal' | 'commerce' }) {
  const c = content<LegalContent>('legal', locale), d = c[name]
  const store = site(locale).appStoreName, sections = name === 'legal' ? [...d.sections, { title: store.title, text: [store.text] } as Doc['sections'][number]] : d.sections
  return (
    <>
      <section className="dark"><div className="wrap"><div className="hero-text" style={{ maxWidth: 860 }}><h1>{d.title}</h1><p style={{ marginTop: 24, fontSize: '1.125rem', color: 'var(--sub)' }}>{d.lead}</p></div></div></section>
      <div className="sec"><div className="wrap doc">{sections.map((s) => <section key={s.title}><h2>{s.title}</h2><div>{s.text.map((p) => p === '{prices}' ? <Prices key={p} locale={locale} /> : <p key={p}>{p}</p>)}{s.links ? <ul>{s.links.map((x) => <li key={x.href}><a href={x.href.replace(/^~/, `/${locale}`)}>{x.label}</a></li>)}</ul> : null}</div></section>)}<p className="note">{c.updatedLabel}: {c.updated}</p></div></div>
    </>
  )
}

type Labels = Record<'annual' | 'initiation' | 'application' | 'incl' | 'excl', string>
function Prices({ locale }: { locale: Locale }) {
  const p = pricing(locale), m = content<{ membership: { labels: Labels; tiers: Record<string, { name: string }> } }>('precision-health', locale).membership, L = m.labels
  const show = (x: { incl: string; excl: string }) => `${x.incl} (${L.incl}) / ${x.excl} (${L.excl})`
  return <><p>{L.application}: {show(p.applicationFee)}</p>{p.tiers.map((t) => <p key={t.id}><strong style={{ fontWeight: 500 }}>{m.tiers[t.id].name}</strong><br />{L.initiation}: {show(t.initiation)}<br />{L.annual}: {show(t.annual)}</p>)}</>
}
