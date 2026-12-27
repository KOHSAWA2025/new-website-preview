import Image from 'next/image'
import { ClosedLoop } from '@/components/ClosedLoop'
import { Procedure, type Phase } from '@/components/Procedure'
import { Btn, Closing, Full, PageHero, Prose, Seq, Split } from '@/components/ui'
import { content, site, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type ServiceField = 'objective' | 'protocols' | 'materials' | 'parameters' | 'outputs' | 'turnaround' | 'pricing' | 'availability'
type C = {
  meta: Meta; hero: Record<'title' | 'lead' | 'primary' | 'secondary', string>
  overview: { title: string; text: string[]; statusTitle: string; now: { label: string; items: string[] }; next: { label: string; items: string[] } }
  features: { title: string; groups: { title: string; items: Item[] }[] }; atlas: { title: string; text: string; link: string }
  loop: { title: string; text: string; digital: string; physical: string; human: string; steps: { side: 'digital' | 'physical' | 'human'; title: string; text: string }[] }
  sop: { title: string; text: string; phases: Phase[] }
  catalog: { title: string; empty: string; labels: Record<ServiceField, string>; items: ({ category: string } & Partial<Record<ServiceField, string>>)[] }
  pricing: { title: string; text: string; steps: string[]; note: string }; cta: Cta
}
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/cloud-lab', content<C>('cloud-lab', l).meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('cloud-lab', l), s = site(l), a = content<{ alt: string; caption: string }>('home', l) as unknown as { atlas: { alt: string; caption: string } }
  return (
    <>
      <PageHero title={c.hero.title} lead={c.hero.lead} art="cloud-lab" artLabel={s.divisions[1].graphic}><Btn href={`/${l}/cloud-lab/request`}>{c.hero.primary}</Btn><Btn alt href={`/${l}/cloud-lab/instrument-atlas`}>{c.hero.secondary}</Btn></PageHero>
      <Split title={c.overview.title}>
        <Prose text={c.overview.text} />
        <h3 className="sub-title">{c.overview.statusTitle}</h3>
        <div className="status" style={{ marginTop: 18 }}>
          <div><h3>{c.overview.now.label}</h3><ul>{c.overview.now.items.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div className="next"><h3>{c.overview.next.label}</h3><ul>{c.overview.next.items.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
      </Split>
      <section className="sec dark"><div className="wrap media">
        <div><h2>{c.atlas.title}</h2><p>{c.atlas.text}</p><div className="btns"><Btn href={`/${l}/cloud-lab/instrument-atlas`}>{c.atlas.link}</Btn></div></div>
        <figure><Image src="/atlas/poster.jpg" width={1600} height={1000} sizes="(max-width:900px) 100vw, 66vw" alt={a.atlas.alt} /><figcaption>{a.atlas.caption}</figcaption></figure>
      </div></section>
      <Full title={c.features.title}>
        <div className="cols">{c.features.groups.map((g) => <div key={g.title}><h3>{g.title}</h3><ul className="tags" style={{ gridTemplateColumns: '1fr' }}>{g.items.map((i) => <li key={i.title}>{i.title}<br /><span style={{ color: 'var(--sub)', fontSize: '.9375rem' }}>{i.text}</span></li>)}</ul></div>)}</div>
      </Full>
      <Full title={c.loop.title} text={c.loop.text} tone="dark"><ClosedLoop steps={c.loop.steps} labels={c.loop} /></Full>
      <Full title={c.sop.title} text={c.sop.text} id="procedure"><Procedure phases={c.sop.phases} labels={s.ui} /></Full>
      <Split title={c.catalog.title} tone="off" id="services">
        {c.catalog.items.length ? c.catalog.items.map((i) => <details className="stage" key={i.category}><summary><span className="n" /><div><strong>{i.category}</strong><p>{i.objective}</p></div><i className="plus" aria-hidden /></summary><dl className="fees" style={{ marginLeft: 56 }}>{(Object.keys(c.catalog.labels) as ServiceField[]).filter((k) => i[k]).map((k) => <div key={k}><dt>{c.catalog.labels[k]}</dt><dd style={{ whiteSpace: 'normal' }}>{i[k]}</dd></div>)}</dl></details>) : <Prose text={[c.catalog.empty]} />}
      </Split>
      <Full title={c.pricing.title} text={c.pricing.text} tone="off"><Seq items={c.pricing.steps} /><p className="note">{c.pricing.note}</p></Full>
      <Closing cta={c.cta} href={`/${l}/cloud-lab/request`} />
    </>
  )
}
