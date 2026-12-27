import { chromium } from 'playwright-core'
const base=process.argv[2]||'http://localhost:4310'
const pages=['','/engine','/drug-discovery','/cloud-lab','/cloud-lab/instrument-atlas','/cloud-lab/request','/security','/precision-health','/precision-health/membership','/precision-health/apply','/products','/products/os-note','/company','/contact','/privacy','/legal','/commercial-transactions']
const urls=['en','ja'].flatMap(l=>pages.map(p=>'/'+l+p)).concat(['/osnote/en/privacy','/osnote/ja/support','/osnote/privacy'])
const b=await chromium.launch({channel:'chrome'})
const links=new Set()
await Promise.all([1440,768,390,320].map(async(w)=>{
 const c=await b.newContext({viewport:{width:w,height:844},reducedMotion:'reduce'})
 for(const u of urls){
  const p=await c.newPage(); const errs=[]
  p.on('console',m=>m.type()==='error'&&errs.push(m.text().slice(0,200))); p.on('pageerror',e=>errs.push('PE '+e.message.slice(0,200)))
  p.on('response',r=>r.status()>=400&&errs.push(r.status()+' '+r.url()))
  const r=await p.goto(base+u,{waitUntil:'load'}); await p.waitForTimeout(250)
  const d=await p.evaluate(()=>{
   const W=document.documentElement.clientWidth, out=[]
   const over=document.documentElement.scrollWidth-W
   if(over>0) for(const e of document.querySelectorAll('body *')){const q=e.getBoundingClientRect(); if(q.right>W+1&&q.width) out.push(e.tagName+'.'+String(e.className).slice(0,30)+' '+Math.round(q.right))}
   const h=[...document.querySelectorAll('h1,h2,h3,h4,h5')].map(e=>+e.tagName[1]); const skips=h.filter((x,i)=>i&&x>h[i-1]+1).length
   const ids=[...document.querySelectorAll('[id]')].map(e=>e.id); 
   return {over,out:out.slice(0,4),h1:h.filter(x=>x===1).length,skips,dup:ids.filter((x,i)=>ids.indexOf(x)!==i),
    noalt:document.querySelectorAll('img:not([alt])').length, noname:[...document.querySelectorAll('button,a')].filter(e=>!(e.textContent.trim()||e.getAttribute('aria-label')||e.querySelector('img[alt]:not([alt=""]),svg[aria-label],title'))).length,
    unl:[...document.querySelectorAll('input:not([type=hidden]),textarea,select')].filter(e=>!e.labels?.length&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')).map(e=>e.name),
    title:document.title,desc:document.querySelector('meta[name=description]')?.content?.length,lang:document.documentElement.lang,can:document.querySelector('link[rel=canonical]')?.href,alt:document.querySelectorAll('link[hreflang]').length,
    main:document.querySelectorAll('main').length,links:[...document.querySelectorAll('a[href]')].map(a=>a.href)}})
  d.links.forEach(l=>links.add(l)); const bad=r.status()!==200||errs.length||d.over>0||d.h1!==1||d.skips||d.dup.length||d.noalt||d.noname||d.unl.length||d.main!==1
  if(bad){const{links:_,...x}=d;console.log(w,u,r.status(),JSON.stringify(x),errs)}
  if(w===1440)console.log('  ',u,'|',d.title,'|',d.desc,d.lang,d.alt)
  await p.close()}
 await c.close()}))
await b.close()
console.log('LINKS')
for(const l of links){ if(!l.startsWith(base)){console.log(' ext',l);continue} const [path,hash]=l.split('#'); const r=await fetch(path,{redirect:'manual'}); if(r.status!==200)console.log(r.status,l,r.headers.get('location')); else if(hash){const t=await r.text(); if(!t.includes(`id="${hash}"`))console.log('missing anchor',l)}}
