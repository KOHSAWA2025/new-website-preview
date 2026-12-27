import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Btn, Cols, Full, PageHero, Prose, Rows, Split, Tags } from '@/components/ui'
import { site } from '@/lib/content'
import { getLocale, pageMeta } from '@/lib/page'
import { products } from '@/lib/products'

type Props = { params: Promise<{ locale: string; slug: string }> }
export const generateStaticParams = () => products('en').items.map((p) => ({ slug: p.slug }))
async function load(params: Props['params']) { const l = await getLocale(params), { slug } = await params, c = products(l), p = c.items.find((x) => x.slug === slug); if (!p) notFound(); return { l, c, p } }
export async function generateMetadata({ params }: Props): Promise<Metadata> { const { l, p } = await load(params); return pageMeta(l, `/products/${p.slug}`, { title: p.name, description: p.description }) }

export default async function Page({ params }: Props) {
  const { l, c, p } = await load(params), t = c.labels, store = site(l).appStoreName, d = site(l).divisions.find((x) => x.key === p.division)!
  const img = (f: string) => `/osnote/${l}-${f}.jpg`
  return (
    <>
      <PageHero title={p.name} lead={p.tagline} text={[p.platform, p.status].filter(Boolean).join(l === 'ja' ? '　' : '. ')} media={p.shots[0] ? <Image className="hero-phone" src={img(p.shots[0].file)} width={598} height={1300} sizes="270px" priority alt={p.shots[0].alt} /> : undefined}>
        <Btn href={`/${l}/contact?subject=technology`}>{t.inquiry}</Btn>
      </PageHero>
      <Split title={t.overview}><Prose text={p.overview} /></Split>
      <Full title={t.functions} tone="off"><Cols items={p.functions} /></Full>
      {p.shots.length ? <section className="sec off"><div className="wrap"><div className="shots" tabIndex={0} role="region" aria-label={p.name}>{p.shots.map((s) => <figure key={s.file}><Image src={img(s.file)} width={598} height={1300} sizes="268px" alt={s.alt} /><figcaption>{s.alt}</figcaption></figure>)}</div></div></section> : null}
      <Split title={t.technical}><Rows items={p.technical} /></Split>
      <Split title={t.applications}><Tags items={p.applications} /></Split>
      <Split title={t.limits} tone="off"><div className="letter">{p.limits.map((x) => <p key={x}>{x}</p>)}</div></Split>
      {p.privacyPath ? <Split title={store.title}><p>{store.text}</p></Split> : null}
      <Split title={t.division} tone="off"><p className="big"><Link href={`/${l}/${d.key}`}>{d.name}</Link></p>{p.privacyPath ? <div className="btns"><a className="btn alt" href={p.privacyPath}>{t.privacy}</a><a className="btn alt" href={p.supportPath}>{t.support}</a></div> : null}</Split>
    </>
  )
}
