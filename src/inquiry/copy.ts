import type { ErrorKey, FormKind } from './schema'

export type FieldCopy = { label: string; hint?: string; options?: Record<string, string> }
export type FormCopy = {
  meta?: { title: string; description: string }
  title: string; lead: string; intro: string; reviewTitle: string; review: { title: string; text: string }[]; privacyTitle: string; privacy: string
  submit: string
  sections: Record<string, string>
  fields: Record<string, FieldCopy>
  success: { title: string; text: string; next: string[] }
  mail: { subject: string; intro: string }
}
export type CommonCopy = {
  required: string; optional: string; select: string; send: string; sending: string; fixTitle: string
  errors: Record<ErrorKey | 'rate' | 'server', string>
  success: { reference: string; mailed: string; notMailed: string; nextTitle: string; back: string }
  privacyLink: string; addFile: string; removeFile: string
}
export type FormsContent = Record<FormKind, FormCopy> & {
  common: CommonCopy
  mail: Record<'greeting' | 'greetingNoName' | 'reference' | 'received' | 'review' | 'reviewText' | 'next' | 'confidentiality' | 'confidentialityText' | 'contact', string>
}
