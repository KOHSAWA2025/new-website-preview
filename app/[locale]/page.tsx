import { Phrases } from '@/components/Phrases'
import Image from 'next/image'
import Link from 'next/link'
import { Aperture } from '@/components/Aperture'
import { Btn, Closing, Cols, Full } from '@/components/ui'
import { content, site, type Cta, type Item, type Meta } from '@/lib/content'
import { getLocale, pageMeta, type PageProps } from '@/lib/page'

type Home = {
  meta: Meta; hero: { brand: string; slogan: string; statement: string; bandLabel: string }
  engine: Record<'title' | 'lead' | 'text' | 'matrixCaption' | 'capability' | 'applied' | 'link', string> & { capabilities: { name: string; text: string; d: number[] }[] }
  divisions: { title: string }; atlas: Record<'title' | 'text' | 'link' | 'alt' | 'caption', string>; philosophy: { title: string; items: Item[] }; news: { title: string }; cta: Cta
}
export async function generateMetadata({ params }: PageProps) { const l = await getLocale(params); return pageMeta(l, '', content<Home>('home', l).meta, true) }

export default async function Page({ params }: PageProps) {
  const l = await getLocale(params), c = content<Home>('home', l), s = site(l)
  const news = content<{ items: { date: string; title: string; link?: string }[] }>('news', l).items
  return (
    <>
      <section className="home-hero dark">
        <div className="wrap">
          <div className="intro"><h1 lang="en"><span>{c.hero.brand}<span className="vh" style={{ display: 'inline' }}> — </span></span><span>{c.hero.slogan}</span></h1><p><Phrases text={c.hero.statement} /></p></div>
          <div className="band">
            <Link className="z" href={`/${l}/engine`}>
              <svg viewBox="0 0 74 100" aria-hidden><path d="M.8 1.2H61L.8 98.8H62" fill="none" stroke="#fff" strokeWidth="1.15" strokeLinejoin="miter" /><path d="M.8 5.4H53.6M8.2 94.6H62" stroke="#8fb3a3" strokeWidth=".4" /></svg>
              <div className="cap"><strong>ZOOOO Engine</strong><span>{c.hero.bandLabel}</span></div>
            </Link>
            {s.divisions.map((d) => (
              <Link key={d.key} href={`/${l}/${d.key}`}><div className="o"><Aperture kind={d.key} label={d.graphic} /></div><div className="cap"><strong>{d.short}</strong><span>{d.line}</span></div></Link>
            ))}
          </div>
        </div>
      </section>

      <section className="sec off">
        <div className="wrap split">
          <header><h2><Phrases text={c.engine.title} /></h2><p>{c.engine.lead}</p><p>{c.engine.text}</p><Link className="go" href={`/${l}/engine`}>{c.engine.link}</Link></header>
          <div className="matrix"><table className="table">
            <caption>{c.engine.matrixCaption}</caption>
            <thead><tr><th scope="col">{c.engine.capability}</th>{s.divisions.map((d) => <th scope="col" className="c" key={d.key}>{d.short.replace('プレシジョンヘルス', 'プレシジョン\u200bヘルス')}</th>)}</tr></thead>
            <tbody>{c.engine.capabilities.map((k) => <tr key={k.name}><th scope="row"><strong>{k.name}</strong><span>{k.text}</span></th>{k.d.map((on, i) => <td className="c" key={i}><i className={on ? 'dot on' : 'dot'} aria-hidden /><span className="vh">{on ? c.engine.applied : '–'}</span></td>)}</tr>)}</tbody>
          </table></div>
        </div>
      </section>

      <Full title={c.divisions.title}>
        <ul className="divs">{s.divisions.map((d, i) => <li key={d.key}><Link href={`/${l}/${d.key}`}><span className="n">{`0${i + 1}`}</span><h3>{d.name}</h3><p>{d.line}</p><span className="go">{s.ui.explore}</span></Link></li>)}</ul>
      </Full>

      <section className="sec dark"><div className="wrap media">
        <div><h2><Phrases text={c.atlas.title} /></h2><p>{c.atlas.text}</p><div className="btns"><Btn href={`/${l}/cloud-lab/instrument-atlas`}>{c.atlas.link}</Btn></div></div>
        <figure><Image src="/atlas/poster.jpg" width={1600} height={1000} sizes="(max-width:900px) 100vw, 66vw" alt={c.atlas.alt} /><figcaption>{c.atlas.caption}</figcaption></figure>
      </div></section>

      <Full title={c.philosophy.title}><Cols items={c.philosophy.items} /></Full>

      {news.length ? <Full title={c.news.title} tone="off"><ul className="rows">{news.map((n) => <li key={n.date + n.title}><span className="num">{n.date}</span><p>{n.link ? <a href={n.link}>{n.title}</a> : n.title}</p></li>)}</ul></Full> : null}
      <Closing cta={c.cta} href={`/${l}/contact`} />
    </>
  )
}
