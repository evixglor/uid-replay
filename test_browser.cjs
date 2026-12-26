// Run with node --test test_browser.cjs. No browser or npm installation required.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const engine = require('./replay.js')
const fixture = JSON.parse(fs.readFileSync(__dirname + '/sample.json', 'utf8'))
const { before, after } = fixture

function python(cases) {
  return JSON.parse(execFileSync(process.env.PYTHON || 'python', ['-B', '-c', [
    'import json,sys,uid_replay as u',
    'reports=[]',
    'for pair in json.load(sys.stdin):',
    '    a,b=pair["before"],pair["after"]',
    '    checkpoint=u.make_checkpoint(a,[(i%9+1)/10 for i in range(a["size"])])',
    '    reports.append([u.audit(a,b),checkpoint,u.restore_plan(a,b,checkpoint)])',
    'print(json.dumps(reports))'
  ].join('\n')], { cwd: __dirname, input: JSON.stringify(cases), maxBuffer: 8e6 }))
}

test('the frozen example keeps UID 0 and clears the moved key at 11', () => {
  const report = engine.compare(fixture)
  const checkpoint = engine.example(report)
  assert.equal(checkpoint.synthetic,true)
  assert.deepEqual(checkpoint,require('./example-scores.json'))
  const plan = engine.plan(report, checkpoint)
  assert.equal(report.decisions[11].prior_uid_of_new_key, 121)
  assert.equal(plan.scores[11], 0)
  assert.equal(plan.scores[0], 0.1)
  assert.equal(plan.cleared_nonzero, 101)
  assert.equal(checkpoint.scores[11], 0.3)
})

test('browser and Python agree on every field across resizes and missing evidence', () => {
  const snap = (s, n) => ({...s, size:n, members: before.members.slice(0,n).map(m => [...m])})
  const cases = [fixture]
  for (const [a,b] of [[6,4],[4,6],[9,9]]) {
    for (const change of [
      x => { x.members[1][2] = null },
      x => { x.members[1][2] = 0 },
      x => { x.members[0][2] = 9704999 },
      x => { x.network_registered_at = 9704000 },
      x => { delete x.network_registered_at },
      x => { x.incarnation = 1 },
      x => { [x.members[1][1],x.members[2][1]]=[x.members[2][1],x.members[1][1]] }
    ]) {
      const pair = { format: fixture.format, before: snap(before,a), after: snap(after,b) }
      change(pair.after)
      cases.push(pair)
    }
  }
  const truth = python(cases)
  cases.forEach((pair,i) => {
    const report = engine.compare(pair)
    const {synthetic,...checkpoint} = engine.example(report)
    assert.deepEqual([report,checkpoint,engine.plan(report,checkpoint)],truth[i])
    assert.equal(engine.plan(report, {...checkpoint,synthetic:true}).synthetic,true)
  })
})

test('invalid inputs never look like an empty or shorter graph', () => {
  for (const edit of [
    {size: 4}, {block_hash: before.block_hash}, {height: before.height},
    {genesis: '0x'+'0'.repeat(64)}, {netuid: 8}, {size: true}, {incarnation: -1},
    {members: [[0,'a'.repeat(64),2],[1,'a'.repeat(64),5]], size:2},
    {members: [[1,'b'.repeat(64),2]], size:1},
    {members: [[0,'b'.repeat(64),9705001]], size:1},
    {members: [[0,'b'.repeat(64),false]], size:1},
    {height: 2**53}, {height: 1.5}, {network_registered_at: -1},
  ]) assert.throws(() => engine.compare({...fixture, after:{...after,...edit}}))
  assert.throws(() => engine.compare({...fixture, format:'invalid'}))
  assert.throws(() => engine.parse('{"a":1,"\u0061":2}'))
  assert.throws(() => engine.parse('{"m":[{"n":1,"n":1}]}'))
  assert.deepEqual(engine.parse('{"a":{"k":1},"b":{"k":2}}'),{a:{k:1},b:{k:2}})
})

test('checkpoint identity, length and numbers are checked independently', () => {
  const r = engine.compare(fixture)
  const c = engine.example(r)
  for (const edit of [
    {height: c.height+1}, {block_hash:after.block_hash}, {netuid:true}, {netuid:23},
    {genesis:'0x'+'0'.repeat(64)}, {scores:[]}, {format:'uid-replay/plan/1'}, {synthetic: 'yes'},
    ...[Infinity,NaN,null,'1',true,2**53].map(x=>({scores:[x,...c.scores.slice(1)]}))
  ]) assert.throws(() => engine.plan(r, {...c,...edit}))
  assert.equal(engine.plan(r,c).scores.length,256)
  assert.throws(() => engine.plan(r,engine.parse(JSON.stringify(c).replace('"netuid":1','"netuid":1.0'))))
})

test('the 15 published comparisons agree with Python at both pinned heights', () => {
  const pairs = require('./study.json')
  assert.equal(pairs.length,15)
  const reports = python(pairs)
  pairs.forEach((p,i) => assert.deepEqual(engine.compare(p),reports[i][0]))
})

// Each pair here is a public RPC response for a single UID. Values are SCALE bytes.
function archive(alter = () => {}) {
  const hashes = ['0x'+'b'.repeat(64), '0x'+'a'.repeat(64)]
  const prefix = '0x658faa385070e074c85bf6b568cf0555'
  const records = {
    'a1048e9d244171852dfe8db314dc68ca4f00':'0x0100',
    '271d29b9b717ce3d8c571f1cbc180fa24f00':'0x0100000000000000',
    '29b0b4bcda192c1cf596d879a4e873a64f00':null,
    '9f99a2ce711f3a31b2fc05604c93f1794f000000':'0x'+'00'.repeat(32),
    '5306000b65aa58c97bf98ad9f86190494f000000':'0x0900000000000000'
  }
  return async (method,...args) => {
    let value
    switch(method) {
    case 'chain_getBlockHash':
      assert.ok([0,400].includes(args[0]))
      value=args[0]===0 ? before.genesis : hashes[0]; break
    case 'chain_getFinalizedHead': value=hashes[1];break
    case 'chain_getHeader':
      assert.ok(hashes.includes(args[0]))
      value={number:args[0]===hashes[1]?'0x3e8':'0x190'};break
    case 'state_queryStorageAt': {
      const [keys,block]=args
      assert.ok(hashes.includes(block))
      const changes=keys.map(k=>{
        assert.ok(k.startsWith(prefix))
        const val=records[k.slice(prefix.length)]
        assert.notEqual(val,undefined)
        return [k,val]
      }).reverse()
      value=[{block,changes}];break
    }
    default:assert.fail('Unexpected RPC method '+method)
    }
    return alter(method,value,args) ?? value
  }
}

test('live mode pins hashes, restores reply order and hashes the raw key bytes',async()=>{
  const reader=require('./finney.js')
  const p=await reader.capture(archive(),79,600)
  assert.equal(p.before.height,400)
  assert.equal(p.after.height,1000)
  assert.deepEqual(p.before.members,[[0,'66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925',9]])
  assert.equal(engine.compare(p).counts.keep,1)
  assert.equal(p.before.incarnation,null)
})

test('invalid input, foreign genesis, wrong height and incomplete archive reads fail closed',async()=>{
  const reader=require('./finney.js')
  for (const [sn,gap] of [[-1,600],[65536,600],[79.5,600],[79,0],[79,7200]]) {
    await assert.rejects(reader.capture(archive(),sn,gap),/subnet|window|interval/i)
  }
  const broken=[
    (m,v,args)=>m==='chain_getBlockHash'&&args[0]===0 ? '0x'+'0'.repeat(64):v,
    (m,v)=>m==='chain_getHeader'?{number:'0x320'}:v,
    (m,v)=>{if(m==='state_queryStorageAt')v[0].block='0x'+'f'.repeat(64)},
    (m,v)=>{if(m==='state_queryStorageAt')v[0].changes.pop()},
    (m,v)=>{if(m==='state_queryStorageAt')v[0].changes[0]=v[0].changes[1]},
    (m,v)=>{if(m==='state_queryStorageAt')v[0].changes.at(-1)[1]='0x0000'},
    (m,v)=>{if(m==='state_queryStorageAt'&&v[0].changes.length===2)v[0].changes[0][1]='0x04'},
    (m,v)=>{if(m==='state_queryStorageAt'&&v[0].changes.length===2)v[0].changes[1][1]=null}
  ]
  for(const alter of broken)await assert.rejects(reader.capture(archive(alter),79,600),
    /Finney|height|block|incomplete|storage|members|width|value|key/i)
})
