import Link from 'next/link'
import { Closing, Full, PageHero, Prose, Rows, Split } from '@/components/ui'
import { content, site, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type C = { meta: Meta; hero: { title: string; lead: string; text: string }; principle: { title: string; text: string[] }; layers: { title: string; items: (Item & { bullets: string[] })[] }; capabilities: { title: string; items: Item[] }; relations: { title: string; items: { key: string; text: string }[] }; cta: Cta }
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/engine', content<C>('engine', l).meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('engine', l), s = site(l)
  return (
    <>
      <PageHero {...c.hero} art="engine" artLabel={s.divisions.map((d) => d.graphic).join(', ')} />
      <Split title={c.principle.title}><Prose text={c.principle.text} /></Split>
      <Full title={c.layers.title} tone="off"><div className="cols">{c.layers.items.map((i) => <div key={i.title}><h3>{i.title}</h3><p>{i.text}</p><ul className="tags">{i.bullets.map((b) => <li key={b}>{b}</li>)}</ul></div>)}</div></Full>
      <Split title={c.capabilities.title}><Rows items={c.capabilities.items} /></Split>
      <Full title={c.relations.title} tone="off"><ul className="divs">{c.relations.items.map((r, i) => <li key={r.key}><Link href={`/${l}/${r.key}`}><span className="n">{`0${i + 1}`}</span><h3>{s.divisions[i].name}</h3><p>{r.text}</p><span className="go">{s.ui.explore}</span></Link></li>)}</ul></Full>
      <Closing cta={c.cta} href={`/${l}/contact?subject=technology`} />
    </>
  )
}
