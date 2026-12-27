import { Procedure, type Phase } from '@/components/Procedure'
import { Btn, Closing, Cols, Full, PageHero, Prose, Split, Tags } from '@/components/ui'
import { content, site, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type C = {
  meta: Meta; hero: Record<'title' | 'lead' | 'primary' | 'secondary', string>; overview: { title: string; text: string[]; dataTitle: string; data: string[] }
  philosophy: { title: string; text: string; rightsTitle: string; rights: string[] }; sop: { title: string; text: string; phases: Phase[] }
  timeline: Record<'title' | 'value' | 'approx' | 'text' | 'note', string>
  boundaries: { title: string; providesTitle: string; provides: string[]; notTitle: string; not: string[]; text: string[]; care: string }
  privacy: { title: string; text: string; items: Item[] }; cta: Cta
}
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/precision-health', content<C>('precision-health', l).meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('precision-health', l), s = site(l), b = c.boundaries
  return (
    <>
      <PageHero title={c.hero.title} lead={c.hero.lead} art="precision-health" artLabel={s.divisions[3].graphic}><Btn href={`/${l}/precision-health/membership`}>{c.hero.primary}</Btn><Btn alt href="#stages">{c.hero.secondary}</Btn></PageHero>
      <Split title={c.overview.title}><Prose text={c.overview.text} /><Tags title={c.overview.dataTitle} items={c.overview.data} /></Split>
      <Split title={c.philosophy.title} tone="off"><Prose text={[c.philosophy.text]} /><Tags title={c.philosophy.rightsTitle} items={c.philosophy.rights} /></Split>
      <Full title={c.sop.title} text={c.sop.text} id="stages"><Procedure phases={c.sop.phases} labels={s.ui} /></Full>
      <Split title={c.timeline.title} text={c.timeline.text} tone="dark"><p className="period num">{c.timeline.value}</p><p>{c.timeline.approx}</p><p className="note">{c.timeline.note}</p></Split>
      <Split title={b.title}>
        <div className="status" style={{ marginTop: 0 }}>
          <div><h3>{b.providesTitle}</h3><ul>{b.provides.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div className="next"><h3>{b.notTitle}</h3><ul>{b.not.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
        <div className="letter" style={{ marginTop: 36 }}>{b.text.map((p) => <p key={p}>{p}</p>)}<p><strong>{b.care}</strong></p></div>
      </Split>
      <Full title={c.privacy.title} text={c.privacy.text} tone="off"><Cols items={c.privacy.items} /></Full>
      <Closing cta={c.cta} href={`/${l}/precision-health/membership`} />
    </>
  )
}
