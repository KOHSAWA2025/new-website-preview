'use client'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { allFields, forms, validateField, validateFiles, type ErrorKey, type Field, type FormKind } from '@/inquiry/schema'
import type { CommonCopy, FormCopy } from '@/inquiry/copy'
import type { Locale } from '@/lib/i18n'

type Props = {
  kind: FormKind; locale: Locale; copy: FormCopy; common: CommonCopy
  tiers?: { id: string; name: string; fee: string }[]
  /** Shown in the "policy" section, in full size, before the acknowledgements. */
  policy?: ReactNode
  initial?: Record<string, string>
}

export function InquiryForm({ kind, locale, copy, common, tiers = [], policy, initial = {} }: Props) {
  const [errors, setErrors] = useState<Record<string, ErrorKey>>({})
  const [problem, setProblem] = useState<'rate' | 'server' | null>(null)
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [done, setDone] = useState<{ reference: string; acknowledged: boolean; email: string } | null>(null)
  const alertBox = useRef<HTMLDivElement>(null), doneBox = useRef<HTMLDivElement>(null)
  const list = allFields(kind)
  const [alerts, setAlerts] = useState(0)
  const announce = () => setAlerts((n) => n + 1)

  // After a failed attempt, focus moves to the message once it is on the page.
  useEffect(() => { if (alerts) alertBox.current?.focus() }, [alerts])

  useEffect(() => { if (done) { doneBox.current?.focus({ preventScroll: true }); doneBox.current?.scrollIntoView({ block: 'start' }) } }, [done])

  const check = (data: FormData) => {
    const found: Record<string, ErrorKey> = {}
    for (const f of list) {
      const e = f.type === 'files' ? validateFiles(files) : validateField(f, f.type === 'checks' ? data.getAll(f.name).map(String) : String(data.get(f.name) ?? ''))
      if (e) found[f.name] = e
    }
    return found
  }
  const showErrors = (e: Record<string, ErrorKey>) => { setErrors(e); announce() }

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const data = new FormData(ev.currentTarget), found = check(data)
    setProblem(null)
    if (Object.keys(found).length) return showErrors(found)
    setErrors({}); setBusy(true)
    data.delete('files'); files.forEach((f) => data.append('files', f))
    data.set('_kind', kind); data.set('_locale', locale); data.set('_page', location.pathname)
    try {
      const res = await fetch('/api/inquiries', { method: 'POST', body: data }), body = await res.json()
      if (res.ok) setDone({ ...body, email: String(data.get('email')) })
      else if (body.fields) showErrors(body.fields)
      else { setProblem(res.status === 429 ? 'rate' : 'server'); announce() }
    } catch { setProblem('server'); announce() } finally { setBusy(false) }
  }

  // Once a field has been marked, it is checked again as the person corrects it.
  const recheck = (f: Field, form: HTMLFormElement | null) => {
    if (!errors[f.name] || !form) return
    const e = check(new FormData(form))[f.name]
    setErrors((old) => { const next = { ...old }; if (e) next[f.name] = e; else delete next[f.name]; return next })
  }

  if (done) return (
    <div className="done" ref={doneBox} tabIndex={-1} role="status" style={{ outline: 'none' }}>
      <div className="ck" aria-hidden />
      <h2>{copy.success.title}</h2>
      <p style={{ marginTop: 14 }}>{copy.success.text}</p>
      <div className="ref"><span>{common.success.reference}</span><strong className="num">{done.reference}</strong></div>
      <p>{done.acknowledged ? `${common.success.mailed} ${done.email}` : common.success.notMailed}</p>
      <h3>{common.success.nextTitle}</h3>
      <ol>{copy.success.next.map((x) => <li key={x}><span>{x}</span></li>)}</ol>
      <div className="btns"><Link className="btn alt" href={`/${locale}`}>{common.success.back}</Link></div>
    </div>
  )

  const id = (f: Field) => `f-${f.name}`
  const errorText = (f: Field) => errors[f.name] ? <p className="err" id={`${id(f)}-e`}>{common.errors[errors[f.name]]}</p> : null

  const field = (f: Field) => {
    const c = copy.fields[f.name], bad = !!errors[f.name]
    const describe = [c.hint ? `${id(f)}-h` : '', bad ? `${id(f)}-e` : ''].filter(Boolean).join(' ') || undefined
    const flag = <small>{f.required ? common.required : common.optional}</small>
    const hint = c.hint ? <p className="hint" id={`${id(f)}-h`}>{c.hint}</p> : null
    const change = { onChange: (e: { currentTarget: { form: HTMLFormElement | null } }) => recheck(f, e.currentTarget.form) }

    if (f.type === 'accept') return (
      <div className={bad ? 'field bad' : 'field'} key={f.name}>
        <label className="choice solo"><input id={id(f)} type="checkbox" name={f.name} value="yes" aria-invalid={bad} aria-describedby={describe} {...change} /><span>{c.label}{f.name === 'privacy' ? <> <a href={`/${locale}/privacy`} target="_blank">{common.privacyLink}</a></> : null}</span></label>
        {errorText(f)}
      </div>
    )
    if (f.type === 'radio' || f.type === 'tier' || f.type === 'checks') {
      const options = f.type === 'tier' ? tiers.map((t) => ({ v: t.id, label: t.name, side: t.fee })) : f.options!.map((v) => ({ v, label: c.options![v], side: '' }))
      return (
        <div className={bad ? 'field bad' : 'field'} key={f.name} role={f.type === 'checks' ? 'group' : 'radiogroup'} aria-labelledby={`${id(f)}-l`} aria-describedby={describe}>
          <div className="lbl" id={`${id(f)}-l`}>{c.label}{flag}</div>{hint}
          <div className="choices">{options.map((o, i) => (
            <label className="choice" key={o.v}><input id={i ? undefined : id(f)} type={f.type === 'checks' ? 'checkbox' : 'radio'} name={f.name} value={o.v} defaultChecked={initial[f.name] === o.v} {...change} /><span className="t">{o.label}{o.side ? <span className="num">{o.side}</span> : null}</span></label>
          ))}</div>
          {errorText(f)}
        </div>
      )
    }
    if (f.type === 'files') return (
      <div className={bad ? 'field bad' : 'field'} key={f.name}>
        <div className="lbl">{c.label}{flag}</div>{hint}
        {files.length ? <ul className="files" style={{ marginTop: 12 }}>{files.map((x) => <li key={x.name}><span>{x.name}</span><button type="button" onClick={() => { setFiles(files.filter((y) => y !== x)); setErrors(({ files: _, ...rest }) => rest) }}>{common.removeFile}<span className="vh"> {x.name}</span></button></li>)}</ul> : null}
        <label className="btn alt filebtn">{common.addFile}<input id={id(f)} className="vh" type="file" multiple accept=".pdf,.xlsx,.csv" aria-describedby={describe}
          onChange={(e) => { const next = [...files, ...Array.from(e.target.files ?? []).filter((n) => !files.some((o) => o.name === n.name))], p = validateFiles(next); e.target.value = ''; if (p) setErrors({ ...errors, files: p }); else { setFiles(next); setErrors(({ files: _, ...rest }) => rest) } }} /></label>
        {errorText(f)}
      </div>
    )
    const common2 = { id: id(f), name: f.name, 'aria-invalid': bad, 'aria-describedby': describe, 'aria-required': f.required, autoComplete: f.autoComplete, defaultValue: initial[f.name], ...change }
    return (
      <div className={bad ? 'field bad' : 'field'} key={f.name}>
        <label htmlFor={id(f)}>{c.label}{flag}</label>{hint}
        {f.type === 'textarea' ? <textarea {...common2} rows={5} /> : <input {...common2} type={f.type} />}
        {errorText(f)}
      </div>
    )
  }

  const bad = list.filter((f) => errors[f.name])
  return (
    <form className="form" onSubmit={submit} noValidate>
      {bad.length || problem ? (
        <div className="errbox" ref={alertBox} tabIndex={-1} role="alert">
          {problem ? <p>{common.errors[problem]}</p> : <><strong>{common.fixTitle}</strong><ul>{bad.map((f) => <li key={f.name}><a href={`#${id(f)}`} onClick={(e) => { e.preventDefault(); const el = document.getElementById(id(f)); el?.focus(); el?.scrollIntoView({ block: 'center' }) }}>{copy.fields[f.name].label}</a></li>)}</ul></>}
        </div>
      ) : null}
      <div className="trap" aria-hidden><label>Website<input name="_website" tabIndex={-1} autoComplete="off" /></label></div>
      {forms[kind].sections.map((s) => s.id === 'policy' ? <div key={s.id}>{policy}</div> : <fieldset key={s.id}><legend>{copy.sections[s.id]}</legend>{s.fields.map(field)}</fieldset>)}
      <button className="btn" type="submit" disabled={busy}>{busy ? common.sending : copy.submit}</button>
    </form>
  )
}
