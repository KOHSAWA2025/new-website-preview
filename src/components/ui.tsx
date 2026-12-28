import { Phrases } from '@/components/Phrases'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Aperture, type ApertureKind } from './Aperture'
import type { Cta, Item } from '@/lib/content'

export type Tone = 'white' | 'off' | 'dark'
const toneClass = { white: '', off: ' off', dark: ' dark' }

/** The hero of every page. Only the graphic changes. */
export function PageHero({ title, lead, text, art, artLabel, media, children }: { title: string; lead: string; text?: string; art?: ApertureKind; artLabel?: string; media?: ReactNode; children?: ReactNode }) {
  return (
    <section className="hero dark">
      <div className="wrap">
        <div className="hero-text">
          <h1><Phrases text={title} /></h1>
          <p className="lead"><Phrases text={lead} /></p>
          {text ? <p className="more"><Phrases text={text} /></p> : null}
          {children ? <div className="btns">{children}</div> : null}
        </div>
        {media ?? (art ? <div className="hero-art" data-art={art}><Aperture kind={art} label={artLabel ?? ''} /></div> : null)}
      </div>
    </section>
  )
}

export const Btn = ({ href, alt, children }: { href: string; alt?: boolean; children: ReactNode }) => <Link className={alt ? 'btn alt' : 'btn'} href={href}>{children}</Link>

/** Heading on the left, content on the right. */
export function Split({ title, text, tone = 'white', id, aside, children }: { title: string; text?: string; tone?: Tone; id?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={`sec${toneClass[tone]}`} id={id}>
      <div className="wrap split">
        <header><h2><Phrases text={title} /></h2>{text ? <p>{text}</p> : null}{aside}</header>
        <div>{children}</div>
      </div>
    </section>
  )
}

/** Heading above full-width content. */
export function Full({ title, text, tone = 'white', id, children }: { title: string; text?: string; tone?: Tone; id?: string; children: ReactNode }) {
  return (
    <section className={`sec${toneClass[tone]}`} id={id}>
      <div className="wrap"><header className="top"><h2><Phrases text={title} /></h2>{text ? <p>{text}</p> : null}</header>{children}</div>
    </section>
  )
}

export const Prose = ({ text }: { text: string[] }) => <div className="prose">{text.map((p) => <p key={p}>{p}</p>)}</div>
export const Rows = ({ items }: { items: Item[] }) => <ul className="rows">{items.map((i) => <li key={i.title}><h3>{i.title}</h3><p>{i.text}</p></li>)}</ul>
export const Cols = ({ items }: { items: Item[] }) => <ul className="cols">{items.map((i) => <li key={i.title}><h3>{i.title}</h3><p>{i.text}</p></li>)}</ul>
export const Tags = ({ title, items }: { title?: string; items: string[] }) => <>{title ? <h3 className="sub-title">{title}</h3> : null}<ul className="tags">{items.map((i) => <li key={i}>{i}</li>)}</ul></>
export const Seq = ({ items }: { items: (Item | string)[] }) => (
  <ol className={typeof items[0] === 'string' ? 'seq plain' : 'seq'}>
    {items.map((i) => typeof i === 'string' ? <li key={i}><p>{i}</p></li> : <li key={i.title}><h3>{i.title}</h3><p>{i.text}</p></li>)}
  </ol>
)

export function Closing({ cta, href }: { cta: Cta; href: string }) {
  return (
    <section className="cta dark">
      <div className="wrap"><div><h2><Phrases text={cta.title} /></h2><p>{cta.text}</p></div><Btn href={href}>{cta.link}</Btn></div>
    </section>
  )
}
