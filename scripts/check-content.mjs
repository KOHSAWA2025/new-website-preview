// Checks the content files before every build: valid YAML, both languages present, sensible prices.
import fs from 'node:fs'
import * as yaml from 'js-yaml'
const dir = new URL('../content/', import.meta.url)
const problems = []
const latin = /^[\x00-\x7Fβ–—’“”²⁺]*$/
// Strings allowed to be identical in both languages.
const same = /^(https?:|~?\/|\{\w+\}$|[\w.+-]+@|[\d\s:+,-]+$|[A-Z0-9]{2,6}$|[a-z0-9-]+$)|ZOOOO|Os' (LAB|Note)|Cloud Lab|Instrument Atlas|Private (Member|Advanced|Elite|Sovereign)|Uncharted|Simulation|Core|Intelligence/
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.yaml'))) {
  let data
  try { data = yaml.load(fs.readFileSync(new URL(file, dir), 'utf8')) } catch (e) { problems.push(`${file}: ${e.message}`); continue }
  const walk = (v, path) => {
    if (v === null || v === undefined) return problems.push(`${file} ${path}: empty value (a comma or colon in the text? put it in quotes)`)
    if (typeof v === 'object' && !(v instanceof Date)) return Object.entries(v).forEach(([k, x]) => walk(x, `${path}.${k}`))
    if (typeof v !== 'string' || v === '') return
    const parts = v.split(' || ')
    if (parts.length > 2) return problems.push(`${file} ${path}: more than one " || "`)
    if (parts.length === 2) {
      if (!parts[0].trim() || !parts[1].trim()) problems.push(`${file} ${path}: one language is empty`)
      if (/[ぁ-んァ-ヶ]/.test(parts[0])) problems.push(`${file} ${path}: Japanese on the English side`)
    } else if (file !== 'company.yaml' && latin.test(v) && !same.test(v)) problems.push(`${file} ${path}: no Japanese for "${v}"`)
  }
  walk(data, '')
  if (file === 'pricing.yaml') {
    if (!(data.usdToJpy > 0) || !(data.applicationFeeUsd >= 0)) problems.push('pricing.yaml: rate and fee must be numbers')
    for (const t of data.tiers) if (!(t.annualUsd > 0) || !(t.initiationUsd >= 0)) problems.push(`pricing.yaml: check ${t.id}`)
  }
}
if (problems.length) { console.error('Content problems:\n- ' + problems.join('\n- ')); process.exit(1) }
console.log('Content OK')
