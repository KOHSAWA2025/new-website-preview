import Image from 'next/image'
import { Closing, Cols, Full, PageHero, Prose, Rows, Seq, Split, Tags } from '@/components/ui'
import { content, site, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type G = { title: string; text: string; items: Item[] }
type C = {
  meta: Meta; hero: { title: string; lead: string }; overview: { title: string; text: string[]; customersTitle: string; customers: string[] }
  challenges: G; capabilities: G; workflow: { title: string; text: string; steps: Item[] }; applications: G
  research: { title: string; study: { title: string; text: string[]; pathwayLabel: string; pathway: string[]; imageAlt: string; caption: string; note: string }; case: { title: string; text: string[]; safety: Item & { note: string }; stagesTitle: string; stages: Item[]; note: string } }
  collaboration: G; cta: Cta
}
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/drug-discovery', content<C>('drug-discovery', l).meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('drug-discovery', l), r = c.research
  return (
    <>
      <PageHero {...c.hero} art="drug-discovery" artLabel={site(l).divisions[0].graphic} />
      <Split title={c.overview.title}><Prose text={c.overview.text} /><Tags title={c.overview.customersTitle} items={c.overview.customers} /></Split>
      <Full title={c.challenges.title} tone="off"><Cols items={c.challenges.items} /></Full>
      <Split title={c.capabilities.title}><Rows items={c.capabilities.items} /></Split>
      <Full title={c.workflow.title} text={c.workflow.text} tone="dark"><Seq items={c.workflow.steps} /></Full>
      <Split title={c.applications.title} text={c.applications.text}><Rows items={c.applications.items} /></Split>
      <section className="sec off"><div className="wrap">
        <header className="top"><h2>{r.title}</h2></header>
        <div className="media" style={{ gridTemplateColumns: undefined, alignItems: 'start' }}>
          <figure><Image src="/research/beta-cell-step-672.jpg" width={1090} height={1080} sizes="(max-width:900px) 100vw, 33vw" alt={r.study.imageAlt} /><figcaption>{r.study.caption}</figcaption></figure>
          <article><h3 style={{ fontSize: '1.5rem' }}>{r.study.title}</h3>{r.study.text.map((p) => <p key={p}>{p}</p>)}
            <h3 className="sub-title">{r.study.pathwayLabel}</h3><div style={{ marginTop: 20 }}><Seq items={r.study.pathway} /></div><p className="note">{r.study.note}</p></article>
        </div>
      </div></section>
      <Split title={r.case.title} tone="off">
        <Prose text={r.case.text} />
        <div className="policy" style={{ marginTop: 40 }}><h3 style={{ fontSize: '1.5rem', marginBottom: 12 }}>{r.case.safety.title}</h3><p className="big">{r.case.safety.text}</p><p className="terms" style={{ color: 'var(--sub)' }}>{r.case.safety.note}</p></div>
        <h3 className="sub-title" style={{ marginBottom: 16 }}>{r.case.stagesTitle}</h3><Rows items={r.case.stages} />
        <p className="note">{r.case.note}</p>
      </Split>
      <Full title={c.collaboration.title}><Cols items={c.collaboration.items} /></Full>
      <Closing cta={c.cta} href={`/${l}/contact?subject=research`} />
    </>
  )
}
