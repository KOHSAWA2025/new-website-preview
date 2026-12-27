import 'server-only'
import { allFields, type FormKind } from '@/inquiry/schema'
import { content, site } from '@/lib/content'
import { SITE_URL, type Locale } from '@/lib/i18n'
import { pricing } from '@/lib/pricing'
import type { FormCopy, FormsContent } from '@/inquiry/copy'
import type { Inquiry } from './inquiries'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const FONT = "font-family:'Helvetica Neue',Helvetica,Arial,'Hiragino Sans','Noto Sans JP','Yu Gothic',Meiryo,sans-serif"

/** Shared frame of every email: white page, forest header, same wordmark as the website. */
function frame(locale: Locale, title: string, body: string) {
  const s = site(locale)
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head>
<body style="margin:0;background:#f3f6f4;${FONT};color:#1d2422">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6f4"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff">
<tr><td style="background:#0b2b22;padding:36px 40px 40px">
<img src="cid:oslab-logo" width="118" alt="Os&#39; LAB" style="display:block;border:0;color:#ffffff;font-size:18px">
<div style="font-size:26px;line-height:1.35;color:#ffffff;padding-top:36px">${esc(title)}</div></td></tr>
<tr><td style="padding:36px 40px 40px;font-size:15px;line-height:1.75">${body}</td></tr>
<tr><td style="border-top:1px solid #d3dad6;padding:24px 40px 32px;font-size:12px;line-height:1.7;color:#5d6965">
<strong style="color:#1d2422">Os&#39; LAB</strong> &nbsp;Uncharted.<br>${esc(s.companyName)}<br>${esc(s.address)}<br>${esc(s.phone)} &nbsp; ${esc(s.email)}<br><a href="${SITE_URL}/${locale}" style="color:#0f5a42">www.oslab.co.jp</a></td></tr>
</table></td></tr></table></body></html>`
}

const h = (t: string) => `<div style="font-size:15px;font-weight:600;padding:26px 0 6px">${esc(t)}</div>`
const row = (k: string, v: string) =>
  `<tr><td style="border-top:1px solid #d3dad6;padding:12px 16px 12px 0;width:36%;vertical-align:top;color:#5d6965;font-size:13px">${esc(k)}</td><td style="border-top:1px solid #d3dad6;padding:12px 0;vertical-align:top;font-size:14px;word-break:break-word">${esc(v).replace(/\n/g, '<br>')}</td></tr>`
const table = (rows: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`

const formCopy = (kind: FormKind, locale: Locale) => content<FormsContent>('forms', locale)[kind] as FormCopy
const when = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Tokyo' }).format(new Date(iso)) + (locale === 'ja' ? '（日本時間）' : ' (Japan time)')

/** A name is repeated in the confirmation only if it cannot carry a link or an advertisement. */
const safeName = (v: unknown) => (typeof v === 'string' && v.length <= 60 && !/[./:\\@<>\d\n]|www|http/i.test(v) ? v.trim() : '')

export function acknowledgement(q: Inquiry) {
  const c = formCopy(q.kind, q.locale), m = content<FormsContent>('forms', q.locale).mail, s = site(q.locale)
  const name = safeName(q.values.name)
  const hello = name ? m.greeting.replace('{name}', () => name) : m.greetingNoName
  const steps = c.success.next
  const html = frame(q.locale, c.mail.subject,
    `<p style="margin:0 0 14px">${esc(hello)}</p><p style="margin:0 0 24px">${esc(c.mail.intro)}</p>` +
    table(row(m.reference, q.reference) + row(m.received, when(q.receivedAt, q.locale))) +
    h(m.review) + `<div>${esc(m.reviewText)}</div>` +
    h(m.next) + `<ol style="margin:0;padding-left:20px">${steps.map((x) => `<li style="padding:3px 0">${esc(x)}</li>`).join('')}</ol>` +
    h(m.confidentiality) + `<div>${esc(m.confidentialityText)}</div>`)
  const text = [hello, '', c.mail.intro, '', `${m.reference}: ${q.reference}`, `${m.received}: ${when(q.receivedAt, q.locale)}`, '', m.review, m.reviewText, '', m.next, ...steps.map((x, i) => `${i + 1}. ${x}`), '', m.confidentiality, m.confidentialityText, '', '--', "Os' LAB", s.companyName, s.address, s.phone, s.email].join('\n')
  return { subject: `${c.mail.subject} [${q.reference}]`, html, text }
}

export function notification(q: Inquiry) {
  // Internal emails are always in Japanese; the applicant's language is stated.
  const c = formCopy(q.kind, 'ja'), p = pricing('ja')
  const rows: [string, string][] = [['受付番号', q.reference], ['受付日時', when(q.receivedAt, 'ja')], ['申込者の言語', q.locale === 'ja' ? '日本語' : 'English']]
  for (const f of allFields(q.kind)) {
    if (f.type === 'files') { rows.push([c.fields[f.name].label, q.attachments.map((a) => `${a.filename}（${Math.ceil(a.bytes / 1024)} KB）`).join('\n') || 'なし']); continue }
    const v = q.values[f.name], copy = c.fields[f.name]
    const annual = p.tiers.find((t) => t.id === v)?.annual
    const value = f.type === 'accept' ? '確認済み' : f.type === 'tier' ? String(v) + `（年会費 ${annual?.incl ?? ''} 税込、${annual?.excl ?? ''} 税抜）` : ([] as string[]).concat(v ?? []).map((x) => copy.options?.[x] ?? x).join('、')
    rows.push([p.fill(copy.label), value || '（未記入）'])
  }
  const title = { contact: 'お問い合わせ', cloudLab: 'ZOOOO Cloud Lab ご利用相談', membership: 'プライベートメンバーシップ申し込み' }[q.kind]
  return {
    subject: `[${q.reference}] ${title}`,
    html: frame('ja', title, table(rows.map(([k, v]) => row(k, v)).join('')) + `<p style="margin:24px 0 0;font-size:13px;color:#5d6965">このメールに返信すると、申込者に届きます。添付のJSONは、CRMへの取り込み用です。添付ファイルは、送信元を確認してから開いてください。</p>`),
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
  }
}
