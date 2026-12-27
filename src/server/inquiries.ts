import 'server-only'
import { randomInt } from 'node:crypto'
import { forms, type FormKind, type Values } from '@/inquiry/schema'
import type { Locale } from '@/lib/i18n'
import { mailer } from './mailer'
import { acknowledgement, notification } from './mail-templates'

/** One received inquiry, in the format a future CRM can import. Attached to every internal email as JSON. */
export type Inquiry = {
  schemaVersion: 1
  reference: string
  kind: FormKind
  locale: Locale
  receivedAt: string
  page: string
  status: 'received'
  values: Values
  attachments: { filename: string; bytes: number }[]
}
export type Upload = { filename: string; content: Buffer; contentType: string }

/** Where an accepted inquiry goes. A CRM is added by writing one more InquirySink. */
export interface InquirySink { deliver(inquiry: Inquiry, files: Upload[]): Promise<void> }

const emailSink: InquirySink = {
  async deliver(inquiry, files) {
    const to = process.env.INQUIRY_TO
    if (!to) throw new Error('INQUIRY_TO is not set')
    await mailer().send({
      ...notification(inquiry),
      to,
      replyTo: String(inquiry.values.email),
      attachments: [
        ...files,
        { filename: `${inquiry.reference}.json`, content: Buffer.from(JSON.stringify(inquiry, null, 2)), contentType: 'application/json' },
      ],
    })
  },
}

const sinks: InquirySink[] = [emailSink]

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export function newReference(kind: FormKind, now = new Date()) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(now).replaceAll('-', '')
  const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return `${forms[kind].prefix}-${day}-${code}`
}

/** Throws if the inquiry could not be delivered. The result says whether the applicant was sent a confirmation. */
export async function submitInquiry(inquiry: Inquiry, files: Upload[]): Promise<{ acknowledged: boolean }> {
  for (const sink of sinks) await sink.deliver(inquiry, files)
  try {
    await mailer().send({ ...acknowledgement(inquiry), to: String(inquiry.values.email), replyTo: process.env.INQUIRY_TO })
    return { acknowledged: true }
  } catch (e) {
    console.error('acknowledgement failed', inquiry.reference, e instanceof Error ? e.message : '')
    return { acknowledged: false }
  }
}
