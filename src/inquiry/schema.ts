/*
 * The three inquiry forms. The browser and the server validate with the same definitions.
 * Labels are in content/forms.yaml under the same names.
 */
export type FormKind = 'contact' | 'cloudLab' | 'membership'
export type FieldType = 'text' | 'email' | 'tel' | 'textarea' | 'radio' | 'checks' | 'accept' | 'files' | 'tier'
export type Field = { name: string; type: FieldType; required?: boolean; max?: number; options?: string[]; autoComplete?: string }
export type Section = { id: string; fields: Field[] }

export const FILE_LIMIT = { count: 3, bytes: 3 * 1024 * 1024, extensions: ['pdf', 'xlsx', 'csv'] }
const TIERS = ['private-member', 'private-advanced', 'private-elite', 'private-sovereign']

export const forms: Record<FormKind, { prefix: string; sections: Section[] }> = {
  contact: {
    prefix: 'GN',
    sections: [
      { id: 'subject', fields: [{ name: 'category', type: 'radio', required: true, options: ['general', 'research', 'partnership', 'technology', 'media'] }] },
      {
        id: 'you',
        fields: [
          { name: 'name', type: 'text', required: true, max: 100, autoComplete: 'name' },
          { name: 'organization', type: 'text', max: 150, autoComplete: 'organization' },
          { name: 'email', type: 'email', required: true, max: 200, autoComplete: 'email' },
        ],
      },
      { id: 'message', fields: [{ name: 'message', type: 'textarea', required: true, max: 5000 }, { name: 'privacy', type: 'accept', required: true }] },
    ],
  },
  cloudLab: {
    prefix: 'CL',
    sections: [
      {
        id: 'you',
        fields: [
          { name: 'organization', type: 'text', required: true, max: 150, autoComplete: 'organization' },
          { name: 'name', type: 'text', required: true, max: 100, autoComplete: 'name' },
          { name: 'email', type: 'email', required: true, max: 200, autoComplete: 'email' },
        ],
      },
      {
        id: 'project',
        fields: [
          { name: 'researchArea', type: 'text', required: true, max: 200 },
          { name: 'protocolType', type: 'radio', required: true, options: ['standard', 'custom', 'atlas', 'unsure'] },
          { name: 'preferredService', type: 'text', max: 200 },
          { name: 'requirements', type: 'textarea', required: true, max: 6000 },
          { name: 'additional', type: 'textarea', max: 3000 },
        ],
      },
      { id: 'files', fields: [{ name: 'files', type: 'files' }] },
      { id: 'confirm', fields: [{ name: 'review', type: 'accept', required: true }, { name: 'privacy', type: 'accept', required: true }] },
    ],
  },
  membership: {
    prefix: 'PM',
    sections: [
      {
        id: 'you',
        fields: [
          { name: 'name', type: 'text', required: true, max: 100, autoComplete: 'name' },
          { name: 'country', type: 'text', required: true, max: 100, autoComplete: 'country-name' },
          { name: 'email', type: 'email', required: true, max: 200, autoComplete: 'email' },
          { name: 'phone', type: 'tel', required: true, max: 50, autoComplete: 'tel' },
        ],
      },
      {
        id: 'membership',
        fields: [
          { name: 'tier', type: 'tier', required: true, options: TIERS },
          { name: 'objectives', type: 'textarea', required: true, max: 3000 },
          { name: 'healthData', type: 'checks', options: ['recent', 'long', 'omics', 'none'] },
          { name: 'additional', type: 'textarea', max: 3000 },
        ],
      },
      { id: 'policy', fields: [] },
      {
        id: 'confirm',
        fields: ['ackFee', 'ackRefund', 'ackScreening', 'ackTier', 'ackReject', 'ackMedical', 'privacy'].map((name) => ({ name, type: 'accept' as const, required: true })),
      },
    ],
  },
}

export type ErrorKey = 'required' | 'select' | 'email' | 'long' | 'accept' | 'fileType' | 'fileSize' | 'fileCount'
export type Values = Record<string, string | string[]>

export const allFields = (kind: FormKind) => forms[kind].sections.flatMap((s) => s.fields)

const EMAIL = /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\.]{2,}$/

export function validateField(f: Field, raw: string | string[] | undefined): ErrorKey | null {
  if (f.type === 'files') return null
  if (f.type === 'checks') return ([] as string[]).concat(raw ?? []).every((v) => f.options!.includes(v)) ? null : 'select'
  const v = typeof raw === 'string' ? raw.trim() : ''
  if (f.type === 'accept') return v === 'yes' ? null : 'accept'
  if (f.type === 'radio' || f.type === 'tier') return f.options!.includes(v) ? null : 'select'
  if (!v) return f.required ? 'required' : null
  if (f.max && v.length > f.max) return 'long'
  if (f.type === 'email' && !EMAIL.test(v)) return 'email'
  return null
}

export function validateFiles(files: { name: string; size: number }[]): ErrorKey | null {
  if (files.length > FILE_LIMIT.count) return 'fileCount'
  if (files.some((f) => !FILE_LIMIT.extensions.includes(f.name.split('.').pop()!.toLowerCase()))) return 'fileType'
  if (files.reduce((n, f) => n + f.size, 0) > FILE_LIMIT.bytes) return 'fileSize'
  return null
}
