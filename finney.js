// Read-only Subtensor storage adapter. Prefixes are fixed by capture.key(name, 0)[:-4].
// No file input, wallet, configurable RPC URL or transaction methods.
'use strict'
const finney = (() => {
  const genesis = '0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03'
  const endpoint = 'wss://archive.chain.opentensor.ai'
  const prefix = '0x658faa385070e074c85bf6b568cf0555'
  const storage = {
    size: 'a1048e9d244171852dfe8db314dc68ca',
    start: '271d29b9b717ce3d8c571f1cbc180fa2',
    incarnation: '29b0b4bcda192c1cf596d879a4e873a6',
    key: '9f99a2ce711f3a31b2fc05604c93f179',
    registered: '5306000b65aa58c97bf98ad9f8619049'
  }
  const hex = n => n.toString(16).padStart(2,'0')
  const u16 = n => hex(n & 255) + hex(n >> 8)
  const hash = /^0x[0-9a-f]{64}$/
  const check = (v,msg) => { if(!v) throw new Error(msg) }
  const integer = n => Number.isSafeInteger(n) && n >= 0

  function decode(raw, width) {
    check(typeof raw === 'string' && /^0x[0-9a-f]+$/.test(raw) &&
      raw.length === 2+width*2, 'Unexpected storage value or width.')
    return Uint8Array.from(raw.slice(2).match(/../g), v=>Number.parseInt(v,16))
  }
  function number(raw,width) {
    if(raw===null)return null
    const n=decode(raw,width).reduceRight((n,v)=>n*256+v,0)
    check(integer(n),'Storage value exceeds the browser integer limit.')
    return n
  }
  async function fingerprint(raw) {
    const digest=await crypto.subtle.digest('SHA-256',decode(raw,32))
    return Array.from(new Uint8Array(digest),hex).join('')
  }
  async function height(rpc,block) {
    check(typeof block==='string' && hash.test(block),'Invalid block hash.')
    const header=await rpc('chain_getHeader',block)
    check(typeof header?.number==='string' && /^0x[a-f0-9]+$/.test(header.number),'Invalid block header.')
    const n=Number(header.number)
    check(integer(n),'Invalid block height.')
    return n
  }
  async function values(rpc,keys,block) {
    const response=await rpc('state_queryStorageAt',keys,block)
    check(Array.isArray(response) && response.length===1 && response[0]?.block===block,
      'Archive replied for a different block.')
    const rows=response[0].changes
    check(Array.isArray(rows) && rows.length===keys.length &&
      rows.every(row=>Array.isArray(row) && row.length===2),'Incomplete storage response.')
    const keyed=new Map(rows)
    check(keyed.size===keys.length && keys.every(k=>keyed.has(k)), 'Duplicate or missing storage key.')
    return keys.map(k=>keyed.get(k))
  }

  async function snapshot(rpc,sn,block,at,progress) {
    const path = name=>prefix+storage[name]+u16(sn)
    const raw=await values(rpc,['size','start','incarnation'].map(path),block)
    const size=number(raw[0],2)
    check(size>0 && size<=4096,'No supported members at block '+at+' for SN'+sn+'.')
    const members=[]
    for(let i=0;i<size;i+=64) {
      progress('Block '+at.toLocaleString('en-US')+' · '+i+' / '+size+' slots')
      const keys=[]
      for(let j=i;j<Math.min(i+64,size);j++)keys.push(path('key')+u16(j),path('registered')+u16(j))
      const results=await values(rpc,keys,block)
      const batch=await Promise.all(Array.from({length:results.length/2},async (_,j)=>
        [i+j,await fingerprint(results[2*j]),number(results[2*j+1],8)]))
      members.push(...batch)
    }
    return {
      genesis,netuid:sn,block_hash:block,height:at,size,members,
      network_registered_at:number(raw[1],8),incarnation:number(raw[2],8)
    }
  }

  async function capture(rpc,sn,span,progress=()=>{}) {
    check(integer(sn) && sn>0 && sn<=65535,'Use a subnet ID between 1 and 65535.')
    check([600,7200,50400,216000].includes(span),'Invalid block window.')
    check(await rpc('chain_getBlockHash',0)===genesis,'This archive is not Finney.')
    const head=await rpc('chain_getFinalizedHead')
    const last=await height(rpc,head)
    check(last>span,'Window exceeds available block history.')
    const prior=await rpc('chain_getBlockHash',last-span)
    check(prior!==head && await height(rpc,prior)===last-span,'Earlier block height mismatch.')
    const before=await snapshot(rpc,sn,prior,last-span,progress)
    const after=await snapshot(rpc,sn,head,last,progress)
    return {format:'uid-replay/1',before,after}
  }

  // One outstanding request. No retry loop, subscriptions or background polling.
  async function latest(sn,span,signal,progress) {
    check(globalThis.crypto?.subtle,'Open the site over HTTPS to read Finney.')
    const ws=new WebSocket(endpoint)
    let id=0, pending, stopped
    function fail(message) {
      stopped=new Error(message)
      pending?.reject(stopped)
    }
    const cancel=()=>{ fail('Read cancelled.'); ws.close() }
    const wait=()=>new Promise((resolve,reject)=>{
      if(stopped)return reject(stopped)
      const timeout=setTimeout(()=>fail('Archive timed out. Try again later.'),15000)
      pending={
        resolve:v=>{clearTimeout(timeout);pending=null;resolve(v)},
        reject:e=>{clearTimeout(timeout);pending=null;reject(e)}
      }
    })
    ws.onopen=()=>pending?.resolve()
    ws.onclose=()=>fail('Archive disconnected.')
    ws.onerror=()=>fail('Archive unavailable. Check your connection or use a saved report.')
    ws.onmessage=event=>{
      try {
        const reply=JSON.parse(event.data)
        if(reply?.id!==id || reply.jsonrpc!=='2.0')return fail('Unexpected archive response.')
        if(reply.error || reply.result==null)return fail('Archive could not return this block. Try another window.')
        pending?.resolve(reply.result)
      }catch{fail('Invalid archive response.')}
    }
    async function rpc(method,...params) {
      if(stopped)throw stopped
      check(ws.readyState===WebSocket.OPEN,'Archive disconnected.')
      ws.send(JSON.stringify({jsonrpc:'2.0',id:++id,method,params}))
      return wait()
    }
    signal.addEventListener('abort',cancel,{once:true})
    const deadline=setTimeout(()=>fail('Archive time limit reached. Try a smaller subnet.'),90000)
    try{
      check(!signal.aborted,'Read cancelled.')
      await wait()
      return await capture(rpc,sn,span,progress)
    }finally{
      clearTimeout(deadline)
      signal.removeEventListener('abort',cancel)
      ws.close()
    }
  }
  return {capture,latest}
})()
if(typeof module!=='undefined')module.exports=finney
