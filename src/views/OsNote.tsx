'use client'

import Link from 'next/link'
import { useI18n } from '../i18n/useI18n'
import { osnoteContact, osnoteCopy, osnoteLocales, type OsNoteLocale } from '../content/osnote'

type Kind = 'privacy' | 'support'

/** Turns the contact address inside a text into a mail link. */
function WithMail({ text }: { text: string }) {
  const parts = text.split(osnoteContact.email)
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 ? (
            <a className="underline underline-offset-4" href={`mailto:${osnoteContact.email}`}>
              {osnoteContact.email}
            </a>
          ) : null}
          {part}
        </span>
      ))}
    </>
  )
}

/** Privacy policy and support for the Os‘Note app. Without `lang`, the page follows the EN / JP switch. */
export function OsNotePage({ kind, lang }: { kind: Kind; lang?: OsNoteLocale }) {
  const { locale } = useI18n()
  const code: OsNoteLocale = lang ?? locale
  const c = osnoteCopy[code]
  const isPrivacy = kind === 'privacy'
  const other: Kind = isPrivacy ? 'support' : 'privacy'

  return (
    <div lang={code}>
      <section className="border-b border-[color:var(--divider)]">
        <div className="container-x py-16 md:py-24">
          <div className="font-mono text-[11px] tracking-[0.22em] text-[color:var(--text-muted)]">Os‘Note</div>
          <h1 className="headline mt-6">{isPrivacy ? c.privacyTitle : c.supportTitle}</h1>
          {isPrivacy ? (
            <>
              <p className="subtext mt-6 max-w-[64ch]">{c.intro}</p>
              <p className="mt-6 max-w-[64ch] text-[13px] leading-[1.6] text-[color:var(--text-2)]">
                <WithMail text={c.effective} />
              </p>
            </>
          ) : null}
        </div>
      </section>

      <section>
        <div className="container-x py-16 md:py-24">
          <div className="max-w-[72ch] space-y-10">
            {(isPrivacy ? c.policy : c.help).map((s) => (
              <div key={s.title}>
                <h2 className="text-[18px] font-semibold">{s.title}</h2>
                <p className="mt-3 text-[15px] leading-[1.8] text-[color:var(--text-2)]">
                  <WithMail text={s.body} />
                </p>
              </div>
            ))}
            {isPrivacy ? null : (
              <address className="not-italic hairline rounded-lg p-6 text-[14px] leading-[1.8] text-[color:var(--text-2)]">
                {osnoteContact.provider}
                <br />
                {osnoteContact.address}
                <br />
                <a href={`tel:${osnoteContact.phone.replace(/[^+\d]/g, '')}`}>{osnoteContact.phone}</a>
                <br />
                <a href={`mailto:${osnoteContact.email}`}>{osnoteContact.email}</a>
              </address>
            )}
          </div>

          <nav className="mt-16 border-t border-[color:var(--divider)] pt-8 text-[14px]">
            <Link className="underline underline-offset-4" href={lang ? `/osnote/${lang}/${other}` : `/osnote/${other}`}>
              {isPrivacy ? c.supportTitle : c.privacyTitle}
            </Link>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-3">
              {osnoteLocales.map((l) => (
                <Link key={l} href={`/osnote/${l}/${kind}`} lang={l} hrefLang={l} aria-current={l === code ? 'page' : undefined}>
                  {osnoteCopy[l].name}
                </Link>
              ))}
            </div>
          </nav>
        </div>
      </section>
    </div>
  )
}
