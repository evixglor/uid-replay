// UID Replay public site only. No analytics vendor script in the page.
// Keep the collector's public site identifier separate from all account credentials.
const usage = (() => {
  const muted = {saved(){}, completed(){}}
  const home = '/uid-replay/'
  if (location.origin !== 'https://evixglor.github.io' ||
      ![home,home+'index.html'].includes(location.pathname) || window.self !== window.top ||
      navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' ||
      window.doNotTrack === '1' || navigator.msDoNotTrack === '1' ||
      new URLSearchParams(location.search).getAll('stats').includes('off') ||
      !globalThis.crypto?.randomUUID || typeof fetch !== 'function') return muted

  const site = '295dd1ac-f02a-472a-bebe-31433f842241'
  const endpoint = 'https://www.chirio.dev/api/analytics/collect'
  const key = 'uid-replay:usage:v1:'
  const memory = new Map()
  let useMemory=false, inspected=false
  let privateMode = false, session = '', choice = read('choice')
  const sources = ['github.com','github.io','bittensor.com','bittensor.ai','discord.com',
    'discord.gg','x.com','t.co','twitter.com','reddit.com','google.com','bing.com',
    'duckduckgo.com','hackquest.io','t.me','linkedin.com','taos.im','macrocosmos.ai']

  // Record only the decision and two non-identifying UTC dates. In restricted
  // browsers the fallback lasts for the current page only.
  function read(name) {
    if(useMemory)return memory.get(name)
    try { return localStorage.getItem(key+name) }
    catch { useMemory=true; return memory.get(name) }
  }
  function store(name,value) {
    memory.set(name,value)
    try {
      if(value===null)localStorage.removeItem(key+name)
      else localStorage.setItem(key+name,value)
    } catch { useMemory=true }
  }
  function source() {
    try {
      const url = new URL(document.referrer)
      if(!['http:','https:'].includes(url.protocol)||url.origin===location.origin)return null
      const host=sources.find(s=>url.hostname===s||url.hostname.endsWith('.'+s))
      return host?'https://'+host+'/':null
    } catch { return null }
  }
  function send(message) {
    if(privateMode || choice!=='yes' || !session)return
    try {
      // Only a constant path, a random per-load visit, and fixed event categories.
      void fetch(endpoint,{
        method:'POST', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
        keepalive:true, headers:{'Content-Type':'text/plain'},
        body:JSON.stringify({site,session,path:home,...message})
      }).catch(()=>{})
    } catch { /* Counters never interrupt the audit. */ }
  }
  function start() {
    if(privateMode || choice!=='yes' || session || document.visibilityState!=='visible')return
    try { session=crypto.randomUUID() } catch { return }
    send({type:'pageview',referrer:source()})
  }
  function event(name) {
    send({type:'custom',name})
  }
  function daily(name) {
    const today=new Date().toISOString().slice(0,10)
    if(read(name)===today)return
    store(name,today)
    event(name)
  }
  function action(name) {
    if(privateMode || choice!=='yes' || !session)return
    daily('active_day')
    event(name)
  }
  function draw(open=false) {
    $('statsPanel').hidden=privateMode || !open
    $('statsToggle').hidden=privateMode
    $('statsToggle').setAttribute('aria-expanded',String(!privateMode && open))
    put('statsToggle',choice==='yes'?'Usage stats on':choice==='no'?'Usage stats off':'Usage stats')
    put('denyStats',choice==='yes'?'Turn off':'No thanks')
    $('allowStats').hidden=choice==='yes'
  }
  function choose(value) {
    if(privateMode)return
    choice=value
    store('choice',value)
    if(value==='no'){
      session=''
      store('analysis_day',null)
      store('active_day',null)
    }
    draw()
    start()
  }
  function pause() {
    privateMode=true
    session=''
    draw()
  }
  // Stop before any selected file is read, even if it is later rejected.
  for(const name of ['snapshots','checkpoint']) {
    $(name).addEventListener('change',pause,{capture:true})
  }
  function inspect(e) {
    if(!e.isTrusted || !pairToSave || !session || inspected)return
    inspected=true
    action('inspect_public')
  }
  for(const name of ['grid','filters','trace']) {
    $(name).addEventListener('click',e=>{
      if(e.target.closest('button'))inspect(e)
    },{capture:true})
  }
  $('grid').addEventListener('keydown',e=>{if(e.key.startsWith('Arrow'))inspect(e)})
  $('lookup').addEventListener('change',e=>{
    if(e.target.value!=='' && e.target.validity.valid)inspect(e)
  })
  $('statsToggle').onclick=()=>draw($('statsPanel').hidden)
  $('denyStats').onclick=()=>choose('no')
  $('allowStats').onclick=()=>choose('yes')
  window.addEventListener('storage',e=>{
    if(e.key!==key+'choice' && e.key!==null)return
    choice=read('choice')
    if(choice!=='yes')session=''
    draw(!choice)
    start()
  })
  document.addEventListener('visibilitychange',start)
  for(const [id,name] of [['download','export_csv'],['savePair','export_pair'],['studyCsv','export_study']]){
    $(id).addEventListener('click',e=>{
      if(e.isTrusted && !$(id).hidden && (id==='studyCsv'||pairToSave))action(name)
    })
  }
  $('compare').addEventListener('click',e=>{
    if(e.isTrusted && !$('comparison').hidden)event('study_open')
  })
  draw(!choice)
  start()
  return {
    saved(sn){
      if(saved.has(sn))action('saved_sn'+sn)
    },
    completed(sn){
      if(privateMode || choice!=='yes' || !session || !Number.isInteger(sn) || sn<1 || sn>65535)return
      daily('analysis_day')
      action('analysis_ok')
      event('live_sn'+sn)
    }
  }
})()
