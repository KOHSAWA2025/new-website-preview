import 'server-only'
import fs from 'node:fs/promises'
import path from 'node:path'
import nodemailer from 'nodemailer'

export type Mail = {
  to: string; replyTo?: string; subject: string; html: string; text: string
  attachments?: { filename: string; content: Buffer; contentType: string; cid?: string }[]
}
export interface Mailer { send(mail: Mail): Promise<void> }

const from = () => {
  const v = process.env.MAIL_FROM
  if (!v) throw new Error('MAIL_FROM is not set')
  return v
}

/** Any SMTP service (Google Workspace, Microsoft 365, a hosting provider). */
const smtp: Mailer = {
  async send(mail) {
    const port = Number(process.env.SMTP_PORT ?? 465)
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      connectionTimeout: 10_000, socketTimeout: 20_000,
    })
    await transport.sendMail({ from: from(), ...mail })
  },
}

/** Local review only: writes each email to .outbox/ instead of sending it. */
const outbox: Mailer = {
  async send(mail) {
    const dir = path.join(process.cwd(), '.outbox')
    await fs.mkdir(dir, { recursive: true })
    const base = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${/\[(.+?)\]/.exec(mail.subject)?.[1] ?? 'mail'}-${mail.to.replace(/[^\w@.-]/g, '_')}`)
    await fs.writeFile(`${base}.html`, `<!-- To: ${mail.to} | Subject: ${mail.subject} -->\n${mail.html.replace('cid:oslab-logo', `data:image/png;base64,${mail.attachments?.find((a) => a.cid)?.content.toString('base64')}`)}`)
    await fs.writeFile(`${base}.txt`, `To: ${mail.to}\nReply-To: ${mail.replyTo ?? ''}\nSubject: ${mail.subject}\nAttachments: ${(mail.attachments ?? []).map((a) => `${a.filename} (${a.content.length} bytes)`).join(', ') || 'none'}\n\n${mail.text}`)
    for (const a of mail.attachments ?? []) if (a.contentType === 'application/json') await fs.writeFile(`${base}.json`, a.content)
  },
}

/** Without a configured provider nothing is accepted, so an inquiry can never be lost silently. */
export function mailer(): Mailer {
  const m = provider()
  // The logo travels inside the message, so it shows even when remote images are blocked.
  return { send: async (mail) => m.send({ ...mail, attachments: [...(mail.attachments ?? []), { filename: 'oslab.png', content: await fs.readFile(path.join(process.cwd(), 'public/brand/logo-email.png')), contentType: 'image/png', cid: 'oslab-logo' }] }) }
}

function provider(): Mailer {
  const p = process.env.MAIL_PROVIDER
  if (p === 'smtp') return smtp
  if (p === 'outbox' && !process.env.VERCEL) return outbox
  throw new Error('MAIL_PROVIDER is not configured')
}
