import { Phrases } from '@/components/Phrases'
import fs from 'node:fs'
import path from 'node:path'
import { AtlasDemo, type AtlasCopy } from '@/components/AtlasDemo'
import { Closing, Cols, Full, Rows, Seq, Split } from '@/components/ui'
import { content, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type C = AtlasCopy & { meta: Meta; hero: { title: string; lead: string }; provenance: { title: string; text: string; items: Item[] }; customer: { title: string; text: string; items: Item[] }; access: { title: string; steps: Item[] }; credit: string; creditLink: string; cta: Cta }
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/cloud-lab/instrument-atlas', content<C>('atlas', l).meta) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<C>('atlas', l)
  const flows = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/atlas/scenes.json'), 'utf8'))
  return (
    <>
      <section className="dark" style={{ paddingBlock: 'clamp(48px,5vw,76px) clamp(56px,6vw,96px)' }}><div className="wrap">
        <header className="top"><h1>{c.hero.title}</h1><p style={{ fontSize: '1.25rem' }}><Phrases text={c.hero.lead} /></p></header>
        <AtlasDemo copy={{ ui: c.ui, workflows: c.workflows }} flows={flows} />
        <p className="note">{c.credit} <a href="/atlas/LICENSE.txt">{c.creditLink}</a></p>
      </div></section>
      <Full title={c.provenance.title} text={c.provenance.text}><Cols items={c.provenance.items} /></Full>
      <Split title={c.customer.title} text={c.customer.text} tone="off"><Rows items={c.customer.items} /></Split>
      <Full title={c.access.title}><Seq items={c.access.steps} /></Full>
      <Closing cta={c.cta} href={`/${l}/cloud-lab/request`} />
    </>
  )
}
