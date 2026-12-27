import Image from 'next/image'
import { Btn, PageHero } from '@/components/ui'
import { site } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'
import { products } from '@/lib/products'

export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '/products', products(l).meta) }
export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = products(l), s = site(l)
  return (
    <>
      <PageHero {...c.hero} art="security" artLabel={s.divisions[2].graphic} />
      <section className="sec"><div className="wrap">{c.items.map((p) => (
        <article className="prod" key={p.slug}><Image src={p.icon} width={96} height={96} alt="" /><div><h2>{p.name}</h2><p style={{ marginTop: 8 }}>{p.tagline}</p><p>{p.platform}{p.status ? <> <span className="pill">{p.status}</span></> : null}</p></div><Btn href={`/${l}/products/${p.slug}`}>{c.labels.view}</Btn></article>
      ))}</div></section>
    </>
  )
}
