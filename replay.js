// Standalone browser implementation. test_browser.cjs compares its output to Python.
'use strict'
const replay = (() => {
  const max = Number.MAX_SAFE_INTEGER
  const hash = /^0x[0-9a-f]{64}$/
  const digest = /^[0-9a-f]{64}$/
  const actions = ['keep', 'reset', 'hold', 'initialize', 'drop']
  const identity = ['genesis', 'netuid', 'height', 'block_hash']
  const scoreFormat = 'uid-replay/scores/1'
  function check(condition, message) {
    if (!condition) throw new Error(message)
  }

  function parse(source) {
    let value
    try { value = JSON.parse(source) }
    catch { throw new Error('Expected valid UTF-8 JSON.') }
    // JSON.parse silently accepts repeated keys and 1.0 in integer fields.
    // Scan the validated tokens, including escaped property names, before use.
    const stack = []
    let field
    for (const [token, colon] of source.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}\[\]]|-?\d[\d.eE+-]*/g)) {
      if (colon) {
        field = JSON.parse(token.slice(0, -colon.length))
        const names = stack.at(-1)
        check(!names.has(field), 'Repeated JSON field.')
        names.add(field)
      } else if (token === '{') {
        stack.push(new Set())
      } else if (token === '[') {
        stack.push(field)
      } else if (token === ']' || token === '}') {
        stack.pop()
      } else if (token[0] !== '"' && stack.at(-1) !== 'scores') {
        check(!/[.eE]/.test(token), 'Use integer notation for snapshot fields.')
      }
      field = colon ? field : undefined
      check(stack.length <= 64, 'JSON nesting exceeds 64 levels.')
    }
    return value
  }

  function uint(value, label, limit = max) {
    check(Number.isSafeInteger(value) && value >= 0 && value <= limit, 'Invalid ' + label + '.')
    return value
  }

  function metadata(s) {
    for (const k of ['genesis','block_hash']) {
      check(typeof s?.[k] === 'string' && hash.test(s[k]), 'Invalid ' + k + '.')
    }
    const names = [...identity, 'size', 'network_registered_at', 'incarnation']
    const result = Object.fromEntries(names.map(k => [k, s[k] ?? null]))
    uint(s.netuid, 'netuid', 65535)
    uint(s.height, 'height')
    if (s.network_registered_at != null) uint(s.network_registered_at,'network registration',s.height)
    if (s.incarnation != null) uint(s.incarnation,'incarnation')
    return result
  }

  function snapshot(s) {
    const meta = metadata(s)
    const members = s.members
    const keys = new Map()
    check(Array.isArray(members) && members.length > 0 &&
          members.length === uint(s.size,'size',4096), 'Check snapshot size and member count.')
    members.forEach((m, i) => {
      check(Array.isArray(m) && m.length === 3 && m[0] === i, 'Expected ordered UID ' + i + '.')
      check(typeof m[1] === 'string' && digest.test(m[1]) && !keys.has(m[1]),
            'Invalid or repeated key at UID ' + i + '.')
      if (m[2] !== null) uint(m[2], 'registration at UID ' + i, meta.height)
      keys.set(m[1], i)
    })
    return {meta, members, keys}
  }

  function context(a,b) {
    check(a.genesis === b.genesis && a.netuid === b.netuid, 'Different networks or subnets.')
    check(a.height < b.height && a.block_hash !== b.block_hash, 'Expected distinct blocks in increasing order.')
    let known = false, missing = false
    for (const k of ['network_registered_at','incarnation']) {
      if (a[k] == null || b[k] == null) missing ||= a[k] !== b[k]
      else if (a[k] !== b[k]) return 'network_changed'
      else known ||= a[k] > 0
    }
    return known && !missing ? 'same_network' : 'network_unknown'
  }

  function classify(ctx,x,y) {
    if (!x) return ['initialize','added']
    if (!y) return ['drop','retired']
    if (ctx === 'network_changed') return ['reset',ctx]
    if (x[1] !== y[1]) return ['reset','key_changed']
    if (ctx === 'network_unknown') return ['hold',ctx]
    if (!x[2] || !y[2]) return ['hold','registration_unknown']
    if (x[2] !== y[2]) return ['reset','registration_changed']
    return ['keep','same_slot_key_registration']
  }

  function compare(bundle) {
    check(bundle?.format === 'uid-replay/1', 'Choose a uid-replay/1 snapshot pair.')
    const a = snapshot(bundle.before), b = snapshot(bundle.after)
    const ctx = context(a.meta,b.meta)
    const counts = Object.fromEntries(actions.map(k => [k,0]))
    const decisions = []
    let moved = 0
    for (let uid = 0; uid < Math.max(a.meta.size,b.meta.size); uid++) {
      const x = a.members[uid], y = b.members[uid]
      const [action,reason] = classify(ctx, x, y)
      const prior = a.keys.get(y?.[1]) ?? null
      if (prior !== null && prior !== uid) moved++
      counts[action]++
      decisions.push({
        uid,action,reason,old_key:x?.[1] ?? null,new_key:y?.[1] ?? null,
        old_registration:x?.[2] ?? null,new_registration:y?.[2] ?? null,
        prior_uid_of_new_key:prior,next_uid_of_old_key:b.keys.get(x?.[1]) ?? null
      })
    }
    return {
      format:bundle.format, genesis:a.meta.genesis, netuid:a.meta.netuid,
      before:a.meta, after:b.meta, context:ctx, counts, decisions,
      old_size:a.meta.size, new_size:b.meta.size, overlap:Math.min(a.meta.size,b.meta.size),
      blocked_carries:counts.hold + counts.reset, moved_keys:moved
    }
  }

  function example(report) {
    return {
      format:scoreFormat, synthetic:true, ...Object.fromEntries(identity.map(k => [k,report.before[k]])),
      scores:Array.from({length:report.old_size}, (_,i) => (i%9+1)/10)
    }
  }

  function plan(report,checkpoint) {
    check(checkpoint?.format === scoreFormat, 'Choose a uid-replay/scores/1 checkpoint.')
    for (const k of identity) {
      check(checkpoint[k] === report.before[k], 'Checkpoint ' + k + ' must match the earlier snapshot.')
    }
    const old = checkpoint.scores
    check(checkpoint.synthetic === undefined || typeof checkpoint.synthetic === 'boolean',
          'Expected a boolean synthetic flag.')
    check(Array.isArray(old) && old.length === report.old_size, 'Score count must match the earlier snapshot.')
    check(old.every(x => Number.isFinite(x) && Math.abs(x) <= max), 'Invalid numeric score.')
    const scores = [], review_uids = []
    let cleared_nonzero = 0, retired_nonzero = 0
    for (const {action,uid} of report.decisions) {
      if (action === 'hold') review_uids.push(uid)
      if (action === 'drop') {
        if (old[uid] !== 0) retired_nonzero++
        continue
      }
      if ((action === 'hold' || action === 'reset') && old[uid] !== 0) cleared_nonzero++
      scores.push(action === 'keep' ? old[uid] : 0)
    }
    return {
      format:'uid-replay/plan/1',before:report.before,after:report.after,counts:report.counts,
      scores,review_uids,cleared_nonzero,retired_nonzero,...(checkpoint.synthetic ? {synthetic:true} : {})
    }
  }
  return {parse, compare, plan, example}
})()
if (typeof module !== 'undefined') module.exports = replay
