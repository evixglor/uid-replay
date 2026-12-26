// Inlined only into the public explorer by publish.py, inside the viewer scope.
const saved=new Map(study.map(pair=>[pair.before.netuid,{pair,report:replay.compare(pair)}]))
const picker=$('subnet'), custom=$('customNet'), windowSize=$('windowSize')
let pairToSave, fixed, activeRead
const descriptions={
  ready:'Saved reports work offline. Analyze latest reads public blocks from the Finney archive.',
  local:'Local snapshot pair. The archive never receives files or scores.'
}
function announce(text,tone=''){
  put('notice',text)
  $('notice').dataset.tone=tone
}
function writeRoute(hash){
  if(location.hash!==hash)history.replaceState(null,'',location.href.split('#')[0]+hash)
}
function busy(state){
  $('refresh').hidden=state
  $('cancelRead').hidden=!state
  for(const id of ['subnet','windowSize','customNet','openScores','openPair','useExample']){
    $(id).disabled=state
  }
}
function stop(){
  activeRead?.abort()
  activeRead=null
  busy(false)
}
function showTable(show){
  $('comparison').hidden=!show
  $('copyReport').hidden=!show&&!fixed
  put('copyReport',show?'Copy study link':'Copy link')
  $('savePair').hidden=show||!pairToSave
  $('compare').setAttribute('aria-expanded',String(show))
}
function contextControls(pair,recorded){
  pairToSave=pair
  fixed=recorded
  $('source').classList.toggle('live',!!pair && !recorded)
  $('resetReport').hidden=recorded
  put('resetReport','Back to study')
  const known=saved.has(current.netuid)
  picker.value=known?String(current.netuid):'custom'
  $('customField').hidden=known
  if(!known)custom.value=current.netuid
  showTable(false)
}
function selectSaved(sn){
  const entry=saved.get(sn)
  if(!entry)return
  stop()
  reset()
  view(entry.report)
  contextControls(entry.pair,true)
  put('source','Saved · 26 Dec 2026')
  windowSize.value='7200'
  announce(descriptions.ready)
  writeRoute('#sn'+sn)
}
function navigate(){
  const show=location.hash==='#compare'
  const requested=Number(/^#sn([1-9]\d{0,4})$/.exec(location.hash)?.[1])
  selectSaved(saved.has(requested)?requested:79)
  if(show){
    showTable(true)
    writeRoute('#compare')
  }
}
function inputChanged(e){
  stop()
  if(picker.value!=='custom'){
    selectSaved(Number(picker.value))
    if(e.isTrusted)usage.saved(Number(picker.value))
  }else{
    $('customField').hidden=false
    custom.value=''
    custom.focus()
    announce('Enter a subnet ID, then analyze. The current report stays visible until a complete read.')
  }
}
for(const sn of saved.keys())picker.add(new Option('SN'+sn,String(sn)))
picker.add(new Option('Other subnet…','custom'))
picker.onchange=inputChanged
windowSize.onchange=()=>announce('The window applies to the next archive read. The displayed blocks have not changed.')
$('compare').onclick=()=>{
  const visible=$('comparison').hidden
  showTable(visible)
  writeRoute(visible?'#compare':fixed?'#sn'+current.netuid:'')
}
$('resetReport').onclick=()=>selectSaved(79)
window.addEventListener('hashchange',navigate)
onImport=()=>{
  stop()
  contextControls(null,false)
  writeRoute('')
  announce(descriptions.local)
}
$('savePair').onclick=()=>{
  if(pairToSave)save(JSON.stringify(pairToSave)+'\n','application/json','-snapshots.json')
}
$('copyReport').onclick=async()=>{
  if(!fixed&&$('comparison').hidden)return
  const hash=$('comparison').hidden?'#sn'+current.netuid:'#compare'
  const url='https://evixglor.github.io/uid-replay/'+hash
  try{
    await navigator.clipboard.writeText(url)
    announce('Copied the public '+(hash==='#compare'?'comparison':'report')+' link. Scores stay local.')
  }catch{announce(url)}
}
$('cancelRead').onclick=()=>{
  stop()
  announce('Read cancelled. The previous report is still displayed.')
}
custom.onkeydown=e=>{if(e.key==='Enter')$('refresh').click()}
$('refresh').onclick=async()=>{
  const sn=Number(picker.value==='custom'?custom.value:picker.value)
  if(!Number.isInteger(sn)||sn<1||sn>65535){
    announce('Use a subnet ID from 1 to 65535.','error')
    custom.focus()
    return
  }
  stop()
  reset()
  showTable(false)
  if(location.hash==='#compare')writeRoute(fixed?'#sn'+current.netuid:'')
  const reader=new AbortController()
  activeRead=reader
  busy(true)
  function progress(t){
    if(activeRead===reader)announce('Reading SN'+sn+' · '+t,'working')
  }
  progress('Connecting to Finney…')
  try{
    const pair=await finney.latest(sn,Number(windowSize.value),reader.signal,progress)
    if(activeRead!==reader)return
    const report=replay.compare(pair)
    reset()
    view(report)
    contextControls(pair,false)
    writeRoute('')
    put('source','Archive read')
    announce('Read at '+new Date().toISOString().slice(0,19).replace('T',' ')+' UTC. Save the pair to reproduce these blocks.')
    usage.completed(sn)
  }catch(error){
    if(activeRead===reader)announce('SN'+sn+' · '+error.message+' Previous report still displayed.','error')
  }finally{
    if(activeRead===reader)stop()
  }
}

function buildTable(){
  const summary=Array.from(saved.values(),({report:r})=>{
    const changed=r.decisions.filter(row=>row.reason==='key_changed').length
    return {sn:r.netuid,overlap:r.overlap,changed,rate:changed/r.overlap,
      moved:r.moved_keys,added:r.counts.initialize}
  }).sort((a,b)=>b.rate-a.rate || a.sn-b.sn)
  const headings={overlap:'Shared slots',changed:'Keys changed',moved:'Keys moved',added:'Added slots'}
  for(const [k,label] of Object.entries(headings)){
    const metric=el('span',label)
    metric.prepend(el('b',fmt(summary.reduce((sum,r)=>sum+r[k],0))))
    $('studySummary').append(metric)
  }
  const csv=['netuid,before_height,after_height,overlap,key_changed,moved_keys,initialize']
  for(const r of summary){
    const tr=el('tr',''),head=el('th',''),link=el('a','SN'+r.sn)
    link.href='#sn'+r.sn
    link.onclick=e=>{
      if(e.ctrlKey||e.shiftKey||e.metaKey||e.altKey)return
      e.preventDefault()
      selectSaved(r.sn)
      if(e.isTrusted)usage.saved(r.sn)
      picker.focus({preventScroll:true})
      $('subnet').scrollIntoView({block:'nearest'})
    }
    head.scope='row'
    head.append(link)
    const cell=el('td',''),meter=el('div','','meter'),track=el('span',''),bar=el('i','')
    bar.style.width=(100*r.rate)+'%'
    if(r.changed)bar.style.minWidth='2px'
    track.append(bar)
    meter.append(track,el('b',fmt(r.changed)),el('em',(100*r.rate).toFixed(1)+'%'))
    cell.append(meter)
    tr.append(head,el('td',fmt(r.overlap)),cell,el('td',fmt(r.moved)),el('td',fmt(r.added)))
    $('studyRows').append(tr)
    const {before,after}=saved.get(r.sn).pair
    csv.push([r.sn,before.height,after.height,r.overlap,r.changed,r.moved,r.added].join(','))
  }
  $('studyCsv').onclick=()=>save(csv.join('\r\n')+'\r\n','text/csv','.csv','finney-study-9798390-9805590')
}
buildTable()
navigate()
