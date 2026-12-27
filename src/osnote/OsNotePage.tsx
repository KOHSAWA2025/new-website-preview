import Link from 'next/link'
import { osnoteContact as contact, osnoteCopy, osnoteLocales, type OsNoteLocale } from './copy'

const withMail = (text: string) => text.split(contact.email).map((part, i) => <span key={i}>{i ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : null}{part}</span>)

/** Why the App Store shows a different company name. It states only the registration, not the legal relationship. */
const storeName: Record<OsNoteLocale, [title: string, text: string]> = {
  en: ['Developer name on the App Store', "This website is published by Os' Lab Co., Ltd. Os' Note is distributed through an Apple developer account registered under the name OZ LABO K.K., so the App Store shows that name. For questions about either, please use the contact address on this page."],
  ja: ['App Storeに表示されるデベロッパ名', "本サイトは、オーズラボ株式会社（英文表記：Os' Lab Co., Ltd.）が運営しています。Os' Noteの配信には「OZ LABO K.K.」の名称で登録されたApple Developerアカウントを使用しているため、App Storeにはこの名称が表示されます。いずれについても、このページの連絡先へお問い合わせください。"],
  'zh-Hans': ['App Store 上显示的开发者名称', "本网站由 Os' Lab Co., Ltd. 发布。Os' Note 通过以 OZ LABO K.K. 名称注册的 Apple 开发者账户发布，因此 App Store 上显示该名称。如有任何疑问，请使用本页面的联系方式。"],
  'zh-Hant': ['App Store 上顯示的開發者名稱', "本網站由 Os' Lab Co., Ltd. 發布。Os' Note 透過以 OZ LABO K.K. 名稱註冊的 Apple 開發者帳號發布，因此 App Store 上顯示該名稱。如有任何疑問，請使用本頁面的聯絡方式。"],
  ko: ['App Store에 표시되는 개발자 이름', "이 웹사이트는 Os' Lab Co., Ltd.가 운영합니다. Os' Note는 OZ LABO K.K.라는 이름으로 등록된 Apple 개발자 계정을 통해 배포되므로 App Store에는 이 이름이 표시됩니다. 문의 사항은 이 페이지의 연락처로 보내 주세요."],
  fr: ["Nom du développeur sur l’App Store", "Ce site est publié par Os' Lab Co., Ltd. Os' Note est distribuée au moyen d’un compte développeur Apple enregistré sous le nom OZ LABO K.K. ; c’est donc ce nom qui apparaît sur l’App Store. Pour toute question, utilisez l’adresse de contact indiquée sur cette page."],
  de: ['Entwicklername im App Store', "Diese Website wird von Os' Lab Co., Ltd. veröffentlicht. Os' Note wird über ein Apple-Entwicklerkonto vertrieben, das unter dem Namen OZ LABO K.K. registriert ist. Daher erscheint im App Store dieser Name. Bei Fragen nutzen Sie bitte die Kontaktadresse auf dieser Seite."],
  es: ['Nombre del desarrollador en el App Store', "Este sitio web lo publica Os' Lab Co., Ltd. Os' Note se distribuye mediante una cuenta de desarrollador de Apple registrada con el nombre OZ LABO K.K., por lo que el App Store muestra ese nombre. Para cualquier pregunta, usa la dirección de contacto de esta página."],
}

/** Privacy policy and support for the Os' Note app. Published in the App Store: keep these addresses. */
export function OsNotePage({ kind, lang }: { kind: 'privacy' | 'support'; lang: OsNoteLocale }) {
  const c = osnoteCopy[lang], privacy = kind === 'privacy', other = privacy ? 'support' : 'privacy'
  return (
    <>
      <section className="dark"><div className="wrap"><div className="hero-text" style={{ maxWidth: 860 }}><p style={{ marginBottom: 16 }}>Os‘Note</p><h1>{privacy ? c.privacyTitle : c.supportTitle}</h1>{privacy ? <><p style={{ marginTop: 24, fontSize: '1.125rem' }}>{c.intro}</p><p style={{ marginTop: 16, color: 'var(--sub)' }}>{withMail(c.effective)}</p></> : null}</div></div></section>
      <div className="sec"><div className="wrap doc">
        {(privacy ? c.policy : c.help).map((s) => <section key={s.title}><h2>{s.title}</h2><p>{withMail(s.body)}</p></section>)}
        <section><h2>{storeName[lang][0]}</h2><p>{storeName[lang][1]}</p></section>
        {privacy ? null : <address style={{ fontStyle: 'normal', borderTop: '1px solid var(--line)', padding: '30px 0' }}>{contact.provider}<br />{contact.address}<br /><a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>{contact.phone}</a><br /><a href={`mailto:${contact.email}`}>{contact.email}</a></address>}
        <nav className="note" style={{ maxWidth: 'none' }}><p><Link href={`/osnote/${lang}/${other}`}>{privacy ? c.supportTitle : c.privacyTitle}</Link></p>
          <ul style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px' }}>{osnoteLocales.map((l) => <li key={l}><Link href={`/osnote/${l}/${kind}`} lang={l} hrefLang={l} aria-current={l === lang ? 'page' : undefined}>{osnoteCopy[l].name}</Link></li>)}</ul></nav>
      </div></div>
    </>
  )
}
