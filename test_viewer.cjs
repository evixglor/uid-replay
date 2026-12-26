// Optional browser integration test. NODE_PATH may point to a local playwright-core install.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { execFileSync } = require('node:child_process')
const fixture = require('./sample.json')

test('a local restore is reversible and never sends scores to the network', async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true})
  const base = pathToFileURL(path.resolve(__dirname,'offline.html')).href
  const bundle = structuredClone(fixture)
  for (const [k,n] of [['before',4],['after',3]]) {
    bundle[k].size = n
    bundle[k].members = fixture.before.members.slice(0,n).map(m => [...m])
  }
  bundle.after.members[1][2] = null
  bundle.after.members[2][2] = 9704998
  const saved = {format:'uid-replay/scores/1',height:bundle.before.height,
    genesis:bundle.before.genesis,netuid:1,block_hash:bundle.before.block_hash,scores:[0.78321,7,9,2]}
  const python = process.env.PYTHON || 'python'
  const expectedCSV = execFileSync(python,['-B','-c',[
    'import csv,sys,uid_replay as u',
    'rows=u.audit(*u.load_pair("sample.json"))["decisions"]',
    'sys.stdout.reconfigure(newline="")',
    'w=csv.DictWriter(sys.stdout,fieldnames=rows[0]);w.writeheader();w.writerows(rows)'
  ].join('\n')], {cwd:__dirname,encoding:'utf8'})
  try {
    for (const [width,height] of [[1360,960],[768,980],[375,825],[320,760]]) {
      const page = await browser.newPage({viewport:{width,height},acceptDownloads:true})
      page.setDefaultTimeout(12000)
      const failures = []
      page.on('pageerror',e=>failures.push(e.message))
      page.on('request',r=>{if(/^https?:/.test(r.url())) failures.push(r.url())})
      await page.goto(base)
      const id = s => page.locator('#'+s)
      const click = name => page.getByRole('button',{name,exact:true}).click()
      const upload = (key,v) => id(key).setInputFiles({
        name:'input.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v))
      })
      const download = async name => {
        const [file] = await Promise.all([page.waitForEvent('download'),id(name).click()])
        return fs.readFileSync(await file.path(),'utf8')
      }
      const noOverflow = async () => assert.equal(
        await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow at '+width)
      const shot = async name => {
        if (process.env.SHOTS) await page.screenshot({path:path.join(process.env.SHOTS,name+'-'+width+'.png'),fullPage:true})
      }
      assert.equal(await id('uid').innerText(),'UID 11')
      assert.deepEqual(await page.evaluate(() => {
        const overlay = getComputedStyle(document.body,'::after')
        return [overlay.backgroundImage,getComputedStyle(document.querySelector('footer'),'::after').content]
      }),['none','none'])
      assert.equal(await id('useExample').count(),1)
      await noOverflow()
      await shot('start')
      await click('Moved 16')
      await click('Incoming key was at UID 121 ↗')
      assert.equal(await id('uid').innerText(),'UID 121')
      await click('Old key now at UID 11 ↗')
      await id('useExample').click()
      assert.match(await id('rows').innerText(),/0\.3/)
      const demo = JSON.parse(await download('downloadPlan'))
      assert.equal(demo.cleared_nonzero,101)
      assert.equal(demo.synthetic,true)
      assert.match(await id('scorePreview').textContent(),/UID 11.*0\.3.*0/)
      await click('Incoming key was at UID 121 ↗')
      assert.match(await id('scorePreview').textContent(),/UID 121/)
      assert.equal(await download('download'),expectedCSV)
      await noOverflow()
      await shot('scores')
      await upload('snapshots',bundle)
      await page.getByRole('button',{name:'Hold 1',exact:true}).waitFor()
      assert.equal(await id('downloadPlan').isVisible(),false)
      await upload('checkpoint',saved)
      await id('downloadPlan').waitFor()
      const plan = JSON.parse(await download('downloadPlan'))
      assert.equal(plan.synthetic,undefined)
      assert.deepEqual(plan.scores,[0.78321,0,0])
      assert.deepEqual(plan.review_uids,[1])
      assert.equal(plan.retired_nonzero,1)
      assert.ok(!(await download('download')).includes('0.78321'))
      await click('Hold 1')
      assert.equal(await id('status').textContent(),'hold')
      await click('Resize 1')
      assert.equal(await id('status').textContent(),'drop')
      await upload('checkpoint',{...saved,height:100})
      await id('error').waitFor()
      assert.match(await id('error').innerText(),/height/)
      assert.equal(await id('downloadPlan').isVisible(),false)
      await upload('snapshots',{...bundle,after:{...bundle.after,size:12}})
      await page.getByText(/member count/).waitFor()
      assert.equal(await id('grid').locator('.slot').count(),4)
      await noOverflow()
      await id('resetReport').click()
      assert.equal(await id('grid').locator('.slot').count(),256)
      assert.equal(await id('error').isVisible(),false)
      await id('lookup').fill('0'); await id('lookup').press('Enter')
      assert.equal(await id('uid').innerText(),'UID 0')
      await id('useExample').click()
      await id('clearScores').click()
      assert.equal(await id('downloadPlan').isVisible(),false)
      assert.deepEqual(failures,[])
      await page.close()
    }
  } finally { await browser.close() }
})

test('public explorer supports offline links, local imports and explicit archive reads', async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true})
  const base = pathToFileURL(path.resolve(__dirname,'index.html')).href
  const errors = []
  try {
    for (const width of [1360,768,375,320]) {
      const page = await browser.newPage({viewport:{width,height:950},acceptDownloads:true})
      page.setDefaultTimeout(7500)
      const id = s => page.locator('#'+s)
      const checkSize = async () => assert.equal(
        await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow at '+width)
      const shot = async name => {
        if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'-'+width+'.png'),fullPage:true})
      }
      let connections=0
      page.on('pageerror',err=>errors.push(err.message))
      page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
      await page.routeWebSocket('wss://archive.chain.opentensor.ai/**', socket=>{
        const i=++connections
        socket.onMessage(raw=>{
          const {id,method,params}=JSON.parse(raw)
          if(i===2)return // a read that a user cancels
          const from='0x'+'a'.repeat(64),to='0x'+'b'.repeat(64)
          const responses={
            chain_getBlockHash:()=>params[0]===0?fixture.before.genesis:from,
            chain_getFinalizedHead:()=>to,
            chain_getHeader:()=>({number:params[0]===from?'0x190':'0x3e8'}),
            state_queryStorageAt:()=>[{
              block:i===3?from:params[1],
              changes:params[0].map((k,j)=>[k,params[0].length===3?
                ['0x0100','0x0100000000000000',null][j]:['0x'+'00'.repeat(32),'0x0200000000000000'][j]])
            }]
          }
          socket.send(JSON.stringify({id,jsonrpc:'2.0',result:responses[method]()}))
        })
      })
      await page.goto(base+'#sn79')
      assert.equal(await id('subnet').count(),1)
      assert.equal(await id('blocked').innerText(),'60')
      assert.equal(await id('moves').innerText(),'5')
      assert.equal(await id('uid').innerText(),'UID 7')
      assert.equal(await id('subnet').inputValue(),'79')
      assert.equal(await page.getByRole('link',{name:'Feedback',exact:true}).isVisible(),true)
      await checkSize()
      await shot('explorer')
      await id('useExample').click()
      await id('subnet').selectOption('13')
      assert.equal(await id('downloadPlan').isVisible(),false)
      assert.equal(await id('blocked').innerText(),'57')
      assert.equal(await id('moves').innerText(),'33')
      assert.ok(page.url().endsWith('#sn13'))
      await id('compare').click()
      assert.equal(await page.locator('#studyRows a').count(),15)
      assert.ok(page.url().endsWith('#compare'))
      const [studyFile]=await Promise.all([page.waitForEvent('download'),id('studyCsv').click()])
      const lines=fs.readFileSync(await studyFile.path(),'utf8').trim().split('\r\n')
      assert.equal(lines.length,16)
      assert.ok(lines.includes('13,9798390,9805590,256,57,33,0'))
      await checkSize()
      await shot('study')
      await page.getByRole('link',{name:'SN3',exact:true}).click()
      await page.getByRole('button',{name:'Resize 10',exact:true}).waitFor()
      assert.equal(await id('slots').innerText(),'1,329')
      await checkSize()
      const [pairFile]=await Promise.all([page.waitForEvent('download'),id('savePair').click()])
      const pair=JSON.parse(fs.readFileSync(await pairFile.path(),'utf8'))
      assert.equal(pair.before.netuid,3)
      assert.equal(pair.after.size,1339)
      assert.ok(!pair.scores)
      await id('snapshots').setInputFiles(path.resolve(__dirname,'sample.json'))
      await page.getByText('Local file',{exact:true}).waitFor()
      assert.equal(await id('uid').innerText(),'UID 11')
      assert.equal(await id('savePair').isVisible(),false)
      await id('subnet').selectOption('66')
      assert.equal(await id('blocked').innerText(),'0')
      assert.equal(connections,0)
      await id('subnet').selectOption('custom')
      await id('customNet').fill('65536')
      await id('refresh').click()
      assert.equal(connections,0)
      await id('customNet').fill('12')
      await id('windowSize').selectOption('600')
      await id('refresh').click()
      await page.getByText('Archive read',{exact:true}).waitFor()
      assert.equal(await id('slots').innerText(),'1')
      assert.match(await id('network').innerText(),/12/)
      assert.equal(await id('to').innerText(),'1,000')
      await id('refresh').click()
      await id('cancelRead').click()
      assert.equal(await id('to').innerText(),'1,000')
      await id('refresh').click()
      await page.getByText(/different block/).waitFor()
      assert.equal(await id('to').innerText(),'1,000')
      await id('resetReport').click()
      assert.equal(await id('blocked').innerText(),'60')
      assert.equal(await id('downloadPlan').isVisible(),false)
      await checkSize()
      if(width===1360){
        await page.goto(base+'#compare')
        await id('studyTitle').waitFor()
        await page.goto(base+'#sn13')
        await page.getByText('UID 2',{exact:true}).waitFor()
        assert.equal(await id('blocked').innerText(),'57')
        assert.equal(await id('comparison').isVisible(),false)
      }
      await page.close()
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})

test('Chirio counts public actions after consent and stops before local file use',async()=>{
  const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true})
  const origin='https://evixglor.github.io/uid-replay/'
  const collect='https://www.chirio.dev/api/analytics/collect'
  const hits=[],unexpected=[],errors=[]
  try{
    const ctx=await browser.newContext({serviceWorkers:'block'})
    const html=fs.readFileSync(path.resolve(__dirname,'index.html'),'utf8')
    // Intercept the entire test origin and every request. Never send test events.
    await ctx.route('**/*',async route=>{
      const request=route.request(), url=request.url()
      if(request.isNavigationRequest()){
        return route.fulfill({contentType:'text/html',body:html})
      }
      if(url===collect){
        hits.push({body:request.postDataJSON(),headers:request.headers()})
        return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}})
      }
      if(!url.endsWith('favicon.ico'))unexpected.push(url)
      await route.abort()
    })
    let response='ok'
    await ctx.routeWebSocket('wss://archive.chain.opentensor.ai/**',ws=>{
      ws.onMessage(raw=>{
        const {id,method,params}=JSON.parse(raw)
        if(response==='stall')return
        const a='0x'+'a'.repeat(64),b='0x'+'b'.repeat(64)
        const values={
          chain_getBlockHash:()=>params[0]===0?fixture.before.genesis:a,
          chain_getFinalizedHead:()=>b,
          chain_getHeader:()=>({number:params[0]===b?'0x3e8':'0x190'}),
          state_queryStorageAt:()=>[{
            block:response==='bad'?a:params[1],
            changes:params[0].map((k,j)=>[k,params[0].length===3?
              ['0x0100','0x0100000000000000',null][j]:['0x'+'00'.repeat(32),'0x0200000000000000'][j]])
          }]
        }
        ws.send(JSON.stringify({id,jsonrpc:'2.0',result:values[method]()}))
      })
    })
    const p=await ctx.newPage()
    p.setDefaultTimeout(5000)
    p.on('pageerror',e=>errors.push(e.message))
    const id=s=>p.locator('#'+s), click=s=>id(s).click()
    const settle=()=>p.waitForLoadState('networkidle')
    // A previous navigation can already be idle while keepalive POSTs are in
    // flight. Arm listeners before the action and wait for the intercepted replies.
    async function expectEvents(tab,names,action) {
      const replies=names.map(name=>tab.waitForResponse(res=>{
        if(res.url()!==collect || res.status()!==204)return false
        const event=res.request().postDataJSON()
        return (event.name ?? event.type)===name
      }))
      await Promise.all([...replies,action()])
    }
    const count=name=>hits.filter(x=>x.body.name===name).length
    const visits=()=>hits.filter(x=>x.body.type==='pageview')
    await p.goto(origin+'?private=SECRET#sn79')
    assert.equal(await id('allowStats').count(),1)
    await click('compare')
    await settle()
    assert.equal(hits.length,0)
    await click('denyStats')
    await p.reload()
    await settle()
    assert.equal(hits.length,0)
    await click('statsToggle')
    await expectEvents(p,['pageview'],()=>click('allowStats'))
    assert.equal(visits().length,1)
    assert.equal(count('active_day'),0)
    await expectEvents(p,['active_day','saved_sn13'],()=>p.getByRole('link',{name:'SN13',exact:true}).click())
    assert.equal(await id('subnet').inputValue(),'13')
    await id('windowSize').selectOption('600')
    for (response of ['bad','stall','ok','ok']){
      const events=response==='ok'?['analysis_ok','live_sn13']:[]
      if(events.length && !count('analysis_day'))events.push('analysis_day')
      await expectEvents(p,events,()=>click('refresh'))
      if(response==='stall')await click('cancelRead')
      await id('refresh').waitFor({state:'visible'})
    }
    for(const [action,event] of [['download','export_csv'],['savePair','export_pair']]){
      await expectEvents(p,[event],()=>Promise.all([p.waitForEvent('download'),click(action)]))
    }
    await expectEvents(p,['study_open'],()=>click('compare'))
    await expectEvents(p,['export_study'],()=>Promise.all([p.waitForEvent('download'),click('studyCsv')]))
    await settle()
    assert.equal(count('analysis_ok'),2)
    assert.equal(count('analysis_day'),1)
    assert.equal(count('active_day'),1)
    assert.equal(count('saved_sn13'),1)
    assert.equal(count('live_sn13'),2)
    assert.equal(count('saved_sn79'),0)
    for(const name of ['export_csv','export_pair','export_study'])assert.equal(count(name),1)
    assert.equal(count('study_open'),1)
    assert.equal(hits.length,12)
    await expectEvents(p,['pageview'],()=>p.goto(origin+'?secret=SECRET',{referer:'https://github.com/x/y?q=SECRET'}))
    await expectEvents(p,['saved_sn1'],()=>id('subnet').press('Home'))
    await expectEvents(p,['inspect_public'],()=>p.locator('#grid .slot').nth(7).click())
    await p.locator('#grid .slot').nth(10).click()
    await settle()
    assert.equal(count('active_day'),1)
    assert.equal(count('saved_sn1'),1)
    assert.equal(count('inspect_public'),1)
    assert.equal(visits().length,2)
    assert.equal(visits()[1].body.referrer,'https://github.com/')
    assert.notEqual(visits()[0].body.session,visits()[1].body.session)
    assert.equal(hits[0].body.path,'/uid-replay/')
    for (const {body,headers} of hits) {
      assert.equal(headers.cookie,undefined)
      assert.equal(headers.referer,undefined)
      assert.equal(body.path,'/uid-replay/')
      assert.ok(Object.keys(body).every(k=>['site','session','type','path','name','referrer'].includes(k)))
      assert.doesNotMatch(JSON.stringify(body),/SECRET|checkpoint|member|0x[0-9a-f]{12}/)
    }
    const n=hits.length
    await id('checkpoint').setInputFiles(path.resolve(__dirname,'example-scores.json'))
    await id('error').waitFor()
    await click('download')
    await id('subnet').selectOption('79')
    await click('compare')
    await settle()
    assert.equal(hits.length,n)
    await p.goto(origin+'?stats=off')
    await click('compare')
    await settle()
    assert.equal(hits.length,n)
    await expectEvents(p,['pageview'],()=>p.goto(origin+'index.html'))
    await settle()
    assert.equal(visits().length,3)
    await click('statsToggle')
    await click('denyStats')
    await id('subnet').selectOption('66')
    await p.reload()
    await settle()
    assert.equal(visits().length,3)
    assert.deepEqual(unexpected,[])
    assert.deepEqual(errors,[])
    const beforeBlocked=hits.length
    for (const [signal,value] of [['globalPrivacyControl',true],['doNotTrack','1']]){
      const tab=await ctx.newPage()
      await tab.addInitScript(([k,v])=>Object.defineProperty(navigator,k,{get:()=>v}),[signal,value])
      await tab.goto(origin)
      assert.equal(await tab.locator('#allowStats').isVisible(),false)
      await tab.locator('#compare').click()
      await tab.close()
    }
    for(const url of ['https://evixglor.github.io/same-score/', 'https://other.invalid/uid-replay/']){
      await p.goto(url)
      assert.equal(await id('allowStats').isVisible(),false)
    }
    assert.equal(hits.length,beforeBlocked)
    const disabled=await ctx.newPage()
    await disabled.addInitScript(()=>Object.defineProperty(window,'localStorage',{get:()=>{throw new Error('Storage disabled')}}))
    await disabled.goto(origin)
    await expectEvents(disabled,['pageview'],()=>disabled.locator('#allowStats').click())
    await expectEvents(disabled,['active_day','saved_sn1'],()=>disabled.locator('#subnet').press('Home'))
    await expectEvents(disabled,['saved_sn3'],()=>disabled.locator('#subnet').press('ArrowDown'))
    await disabled.waitForLoadState('networkidle')
    assert.equal(count('active_day'),2)
    await disabled.locator('#snapshots').setInputFiles(path.resolve(__dirname,'sample.json'))
    await disabled.getByText('Local file',{exact:true}).waitFor()
    const privateCount=hits.length
    await disabled.locator('#grid .slot').nth(8).click()
    await disabled.locator('#compare').click()
    await disabled.waitForLoadState('networkidle')
    assert.equal(hits.length,privateCount)
  }finally{await browser.close()}
})
