// Fixed requirements of the website: prices, procedures, form rules. Run with: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as yaml from 'js-yaml'
import { allFields, forms, validateField, validateFiles } from '../src/inquiry/schema.ts'

const load = (n) => yaml.load(fs.readFileSync(new URL(`../content/${n}.yaml`, import.meta.url), 'utf8'))

test('membership prices, first-year totals and JPY conversion', () => {
  const p = load('pricing')
  assert.equal(p.usdToJpy, 165)
  assert.equal(p.applicationFeeUsd, 500)
  const first = p.tiers.map((t) => t.annualUsd + t.initiationUsd + p.applicationFeeUsd)
  assert.deepEqual(first, [16500, 32500, 65500, 140500])
  assert.deepEqual(first.map((x) => x * p.usdToJpy), [2722500, 5362500, 10807500, 23182500])
})

const stages = (o) => o.phases.flatMap((p) => p.stages)
const find = (o) => o && typeof o === 'object' ? (Array.isArray(o.phases) ? o : Object.values(o).map(find).find(Boolean)) : undefined
test('complete procedures: 13 Cloud Lab stages, 10 membership stages', () => {
  assert.equal(stages(find(load('cloud-lab'))).length, 13)
  assert.equal(stages(find(load('precision-health'))).length, 10)
})

test('every form field has a label, every option a text', () => {
  const copy = load('forms')
  for (const kind of Object.keys(forms)) for (const f of allFields(kind)) {
    const c = copy[kind].fields[f.name]
    assert.ok(c?.label, `${kind}.${f.name}`)
    if (f.options && f.type !== 'tier') for (const o of f.options) assert.ok(c.options?.[o], `${kind}.${f.name}.${o}`)
  }
})

test('form validation', () => {
  const email = { name: 'email', type: 'email', required: true, max: 200 }
  assert.equal(validateField(email, ''), 'required')
  for (const bad of ['a', 'a@b', 'a@b.c', 'a b@c.jp', 'a@b.jp\nBcc: c@d.jp', 'a@b.jp,c@d.jp']) assert.equal(validateField(email, bad), 'email', bad)
  assert.equal(validateField(email, 'name+tag@example.co.jp'), null)
  assert.equal(validateField({ name: 'x', type: 'accept', required: true }, ''), 'accept')
  assert.equal(validateField({ name: 'x', type: 'radio', options: ['a'] }, 'b'), 'select')
  assert.equal(validateFiles([{ name: 'a.exe', size: 1 }]), 'fileType')
  assert.equal(validateFiles([{ name: 'a.PDF', size: 4e6 }]), 'fileSize')
  assert.equal(validateFiles(Array(4).fill({ name: 'a.csv', size: 1 })), 'fileCount')
  assert.equal(validateFiles([{ name: 'a.xlsx', size: 1000 }]), null)
})

test('consumer prices include consumption tax, and the note says so', () => {
  const p = load('pricing'), m = load('precision-health').membership, f = load('forms').membership
  assert.equal(p.consumptionTaxPercent, 10)
  const incl = (x) => Math.round((x * 110) / 100), first = p.tiers.map((t) => t.annualUsd + t.initiationUsd + p.applicationFeeUsd)
  assert.deepEqual(first.map(incl), [18150, 35750, 72050, 154550])
  assert.deepEqual(first.map((x) => incl(x * p.usdToJpy)), [2994750, 5898750, 11888250, 25500750])
  assert.equal(incl(p.applicationFeeUsd * p.usdToJpy), 90750)
  for (const t of [m.policy.lead, f.fields.ackFee.label]) assert.match(t, /{fee} including consumption tax.*\|\|.*{fee}（税込/)
})

test('the client section links no food to a named disease', () => {
  const text = JSON.stringify(load('drug-discovery').research.case) + JSON.stringify(load('drug-discovery').overview)
  assert.doesNotMatch(text, /diabet|gout|liver|糖尿|痛風|肝/i)
})

test('company names are not declared to be the same legal entity', () => {
  const text = JSON.stringify(load('site').appStoreName) + fs.readFileSync(new URL('../src/osnote/copy.ts', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/osnote/OsNotePage.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(text, /same company|同一の会社|同一家公司|OZ LABO K\.K\. ?[(（]/)
})
