import { NextResponse } from 'next/server'
import { allFields, forms, validateField, validateFiles, FILE_LIMIT, type ErrorKey, type FormKind, type Values } from '@/inquiry/schema'
import { isLocale } from '@/lib/i18n'
import { newReference, submitInquiry, type Upload } from '@/server/inquiries'

export const runtime = 'nodejs'

/** Per server instance. Stops simple repetition; add Vercel Firewall rules for stronger limits. */
const recent = new Map<string, number[]>()
function limited(ip: string) {
  const now = Date.now(), windowMs = 10 * 60_000
  const list = (recent.get(ip) ?? []).filter((t) => now - t < windowMs)
  if (list.length >= 5) return true
  list.push(now)
  recent.set(ip, list)
  if (recent.size > 5000) for (const [k, v] of recent) if (now - v[v.length - 1] > windowMs) recent.delete(k)
  return false
}

const fail = (status: number, body: { error: string; fields?: Record<string, ErrorKey> }) => NextResponse.json(body, { status })
const TYPES: Record<string, string> = { pdf: 'application/pdf', csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }

/** The content has to match the extension. */
function genuine(ext: string, b: Buffer) {
  if (ext === 'pdf') return b.subarray(0, 1024).includes('%PDF-')
  if (ext === 'xlsx') return b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]))
  return !b.includes(0)
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get('host'))) return fail(403, { error: 'origin' })
  if (Number(req.headers.get('content-length') ?? 0) > FILE_LIMIT.bytes + 300_000) return fail(413, { error: 'fileSize', fields: { files: 'fileSize' } })

  let data: FormData
  try { data = await req.formData() } catch { return fail(400, { error: 'invalid' }) }
  const kind = String(data.get('_kind')), locale = String(data.get('_locale'))
  if (!Object.hasOwn(forms, kind) || !isLocale(locale)) return fail(400, { error: 'invalid' })

  // Hidden field that people never see. Automated senders fill it in.
  if (data.get('_website')) return fail(400, { error: 'invalid' })

  const values: Values = {}, errors: Record<string, ErrorKey> = {}, uploads: Upload[] = []
  for (const f of allFields(kind as FormKind)) {
    if (f.type === 'files') {
      const files = data.getAll(f.name).filter((x): x is File => x instanceof File && x.size > 0)
      let problem = validateFiles(files)
      if (!problem) {
        for (const file of files) {
          const ext = file.name.split('.').pop()!.toLowerCase(), body = Buffer.from(await file.arrayBuffer())
          if (!genuine(ext, body)) { problem = 'fileType'; break }
          const base = file.name.slice(0, -ext.length - 1).normalize('NFC').replace(/[^\p{L}\p{N} _()-]/gu, '_').slice(0, 80) || 'file'
          uploads.push({ filename: `${base}.${ext}`, content: body, contentType: TYPES[ext] })
        }
      }
      if (problem) errors[f.name] = problem
      continue
    }
    const all = data.getAll(f.name).filter((x): x is string => typeof x === 'string')
    const value = f.type === 'checks' ? all : (all[0] ?? '').replace(/\r\n/g, '\n').trim()
    const e = validateField(f, value)
    if (e) errors[f.name] = e
    // One-line fields never carry line breaks into email headers.
    else values[f.name] = typeof value === 'string' && f.type !== 'textarea' ? value.replace(/[\r\n]+/g, ' ') : value
  }
  if (Object.keys(errors).length) return fail(422, { error: 'fields', fields: errors })

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local'
  if (limited(ip)) return fail(429, { error: 'rate' })

  const reference = newReference(kind as FormKind)
  try {
    const { acknowledged } = await submitInquiry(
      { schemaVersion: 1, reference, kind: kind as FormKind, locale, receivedAt: new Date().toISOString(), page: String(data.get('_page') ?? '').slice(0, 200), status: 'received', values, attachments: uploads.map((u) => ({ filename: u.filename, bytes: u.content.length })) },
      uploads,
    )
    return NextResponse.json({ reference, acknowledged })
  } catch (e) {
    console.error('inquiry not delivered', reference, e instanceof Error ? e.message : '')
    return fail(502, { error: 'server' })
  }
}
