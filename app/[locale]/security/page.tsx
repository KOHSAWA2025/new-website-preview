import Image from 'next/image'
import { Btn, Closing, Cols, Full, PageHero, Prose, Rows, Seq, Split, Tags } from '@/components/ui'
import { content, site, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type G = { title: string; text: string; items: Item[] }
type C = { meta: Meta; hero: { title: string; lead: string }; overview: { title: string; text: string[]; protectTitle: string; protect: string[] }; digital: G; models: G; physical: G; robotics: { title: string; text: string; loop: Item[]; items: string[] }; laboratory: G; osnote: Record<'title' | 'text' | 'link' | 'alt', string>; cta: Cta }
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/security', content<C>('security', l).meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('security', l)
  return (
    <>
      <PageHero {...c.hero} art="security" artLabel={site(l).divisions[2].graphic} />
      <Split title={c.overview.title}><Prose text={c.overview.text} /><Tags title={c.overview.protectTitle} items={c.overview.protect} /></Split>
      <Split title={c.digital.title} tone="off"><Rows items={c.digital.items} /></Split>
      <Split title={c.models.title} text={c.models.text}><Rows items={c.models.items} /></Split>
      <Split title={c.physical.title} text={c.physical.text} tone="off"><Rows items={c.physical.items} /></Split>
      <Full title={c.robotics.title} text={c.robotics.text} tone="dark"><Seq items={c.robotics.loop} /><Tags items={c.robotics.items} /></Full>
      <Full title={c.laboratory.title} text={c.laboratory.text}><Cols items={c.laboratory.items} /></Full>
      <section className="sec off"><div className="wrap split">
        <header><h2>{c.osnote.title}</h2><p>{c.osnote.text}</p><div className="btns"><Btn href={`/${l}/products/os-note`}>{c.osnote.link}</Btn></div></header>
        <div className="shots" tabIndex={0} role="region" aria-label="Os' Note">{['1-notebook', '2-note', '6-unlock'].map((f, i) => <figure key={f}><Image src={`/osnote/${l}-${f}.jpg`} width={598} height={1300} sizes="268px" alt={i ? '' : c.osnote.alt} /></figure>)}</div>
      </div></section>
      <Closing cta={c.cta} href={`/${l}/contact?subject=technology`} />
    </>
  )
}
