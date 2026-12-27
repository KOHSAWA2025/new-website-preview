import { Full, PageHero, Split } from '@/components/ui'
import { content, site, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type C = {
  meta: Meta; hero: { kicker: string; headline: string; subtext: string }
  overview: { headline: string; companyNameEn: string; companyNameJa: string; positioning: string; facts: { label: string; value: string }[]; leadership: { label: string; people: { role: string; name: string }[] } }
  mission: { kicker: string; headline: string; statements: string[]; paragraphs: string[] }
  whatWeDo: { kicker: string; headline: string; subtext: string; bullets: string[] }
}
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/company', content<C>('company', l).meta) }

/** Texts come from the previous website (content/company.yaml). */
export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('company', l), o = c.overview, store = site(l).appStoreName
  return (
    <>
      <PageHero title={c.hero.headline} lead={c.hero.subtext} art="engine" artLabel="" />
      <Split title={o.headline}>
        <h3 style={{ fontSize: '1.5rem' }}>{o.companyNameEn}</h3><p>{o.companyNameJa}</p><p style={{ color: 'var(--sub)', marginBottom: 32 }}>{o.positioning}</p>
        <ul className="rows">{o.facts.map((f) => <li key={f.label}><h3>{f.label}</h3><p>{f.value.includes('@') ? <a href={`mailto:${f.value}`}>{f.value}</a> : f.value}</p></li>)}</ul>
        <h3 className="sub-title" style={{ marginBottom: 16 }}>{o.leadership.label}</h3>
        <ul className="rows">{o.leadership.people.map((p) => <li key={p.name}><h3>{p.role}</h3><p>{p.name}</p></li>)}</ul>
        <h3 className="sub-title">{store.title}</h3><p style={{ marginTop: 12 }}>{store.text}</p>
      </Split>
      <Full title={c.mission.headline} text={c.mission.paragraphs[0]} tone="off"><ul className="cols">{c.mission.statements.map((s) => <li key={s}><h3>{s}</h3></li>)}</ul></Full>
      <Split title={c.whatWeDo.headline} text={c.whatWeDo.subtext}><ul className="tags" style={{ gridTemplateColumns: '1fr', margin: 0 }}>{c.whatWeDo.bullets.map((b) => <li key={b}>{b}</li>)}</ul></Split>
    </>
  )
}
