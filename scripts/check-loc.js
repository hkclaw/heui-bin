/* Locks the nearby-location cadence: five minutes in the foreground, and a fresh fix after a long return. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const rev = fs.readFileSync(path.join(root, 'rev.txt'), 'utf8').trim();
const bundle = fs.readFileSync(path.join(root, 'assets', `index-${rev}.js`), 'utf8');
const start = bundle.indexOf('/* LOC_BEGIN */');
const end = bundle.indexOf('/* LOC_END */');
assert.ok(start >= 0 && end > start, 'location policy missing from the snapshot bundle');
const api = new Function(`${bundle.slice(start, end)}
  return { locPlan, locApply, locWait, LOC_INTERVAL_MS, LOC_AWAY_MS, LOC_CACHE_MS };
`)();

const FIVE = 5 * 60 * 1000;
const TWO = 2 * 60 * 1000;
const now = 1700000000000;
assert.strictEqual(api.LOC_INTERVAL_MS, FIVE);
assert.strictEqual(api.LOC_AWAY_MS, TWO);
assert.strictEqual(api.LOC_CACHE_MS, FIVE);

function locState(patch) {
  return Object.assign({
    phase: 'idle',
    fixAt: 0,
    hiddenAt: 0,
    busy: false,
    freshBusy: false
  }, patch);
}
const here = { lat: 22.281, lng: 114.158, accuracyM: 15 };
const older = { lat: 22.3, lng: 114.2, accuracyM: 40 };

let plan = api.locPlan(locState({ phase: 'idle' }), now, 'start');
assert.deepStrictEqual(plan, { ask: true, fresh: false, blank: true });

plan = api.locPlan(locState({ phase: 'ok', fixAt: now - 4 * 60 * 1000 }), now, 'start');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

for (const reason of ['start', 'tick']) {
  plan = api.locPlan(locState({ phase: 'ok', fixAt: now - FIVE }), now, reason);
  assert.deepStrictEqual(plan, { ask: true, fresh: false, blank: false }, reason);
}

plan = api.locPlan(locState({ phase: 'ok', fixAt: now - FIVE + 1 }), now, 'tick');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

plan = api.locPlan(locState({ phase: 'ok', fixAt: now - FIVE, busy: true }), now, 'tick');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - FIVE,
  hiddenAt: now - 90 * 1000
}), now, 'return');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - FIVE,
  hiddenAt: now - TWO + 1
}), now, 'return');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - 10 * 60 * 1000,
  hiddenAt: now - TWO
}), now, 'return');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: false });

plan = api.locPlan(locState({
  phase: 'idle',
  fixAt: 0,
  hiddenAt: now - TWO
}), now, 'return');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: true });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - FIVE,
  hiddenAt: now - TWO,
  busy: true,
  freshBusy: true
}), now, 'return');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - FIVE,
  hiddenAt: now - TWO,
  busy: true,
  freshBusy: false
}), now, 'return');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: false });

plan = api.locPlan(locState({ phase: 'ok', fixAt: now - 60 * 1000 }), now, 'resume');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: false });

plan = api.locPlan(locState({ phase: 'idle', fixAt: 0 }), now, 'resume');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: true });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - 60 * 1000,
  busy: true,
  freshBusy: true
}), now, 'resume');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - 60 * 1000,
  busy: true,
  freshBusy: true
}), now, 'retry');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: true });

plan = api.locPlan(locState({ phase: 'ok', fixAt: now - 60 * 1000 }), now, 'refetch');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: false });

plan = api.locPlan(locState({ phase: 'idle', fixAt: 0 }), now, 'refetch');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: true });

plan = api.locPlan(locState({
  phase: 'ok',
  fixAt: now - 60 * 1000,
  busy: true,
  freshBusy: true
}), now, 'refetch');
assert.deepStrictEqual(plan, { ask: true, fresh: true, blank: false });

assert.strictEqual(api.locWait(now - 4 * 60 * 1000, now), 60 * 1000);
assert.strictEqual(api.locWait(now - FIVE, now), 0);
assert.strictEqual(api.locWait(0, now), 0);

const arm = bundle.slice(bundle.indexOf('function locArm()'), bundle.indexOf('function Fe('));
assert.ok(arm.includes('locWait(locFixAt,Date.now())'), arm);
assert.ok(arm.includes('setTimeout'), arm);
assert.ok(!arm.includes('setInterval'), arm);
assert.ok(api.locWait(now - FIVE, now) < FIVE);

assert.ok(bundle.includes('data-action="refetch-geo"'));
assert.ok(bundle.includes('更新位置'));
const nearby = bundle.slice(bundle.indexOf('function Ot()'), bundle.indexOf('function q()'));
const denied = nearby.slice(
  nearby.indexOf('St===`denied`||St===`unavailable`'),
  nearby.indexOf('St===`ok`&&!re().kmbReady')
);
assert.ok(denied.includes('data-action="retry-geo"'));
assert.ok(!denied.includes('refetch-geo'));
const listed = nearby.slice(nearby.indexOf('`:B.length?`'));
assert.strictEqual((listed.match(/data-action="refetch-geo"/g) || []).length, 2);

const refetchAt = bundle.indexOf('closest(`[data-action="refetch-geo"]`)');
const refetchHandler = bundle.slice(refetchAt, bundle.indexOf('Dt(`refetch`)'));
assert.ok(refetchHandler.includes('disabled'));
assert.ok(refetchHandler.includes('aria-busy'));
assert.ok(refetchHandler.includes('is-loading'));
assert.ok(refetchHandler.includes('更新中'));
assert.ok(!refetchHandler.includes('R=null'));
assert.ok(!refetchHandler.includes('B=[]'));
assert.ok(!refetchHandler.includes('z=!1'));

const finishAt = bundle.indexOf('let finish=(applied,freshFix)');
const finish = bundle.slice(finishAt, finishAt + 700);
assert.ok(finish.includes('if(gen!==$g)return'));
assert.ok(finish.includes('locArm()}\n    H().name===`home`&&$hp()'));

plan = api.locPlan(locState({ phase: 'ok', fixAt: now - FIVE }), now, 'scroll');
assert.deepStrictEqual(plan, { ask: false, fresh: false, blank: false });

let next = api.locApply(
  { phase: 'ok', fixAt: now - FIVE, fix: older },
  { ok: true, fix: here, at: now }
);
assert.deepStrictEqual(next, { phase: 'ok', fixAt: now, fix: here });

next = api.locApply(
  { phase: 'pending', fixAt: 0, fix: null },
  { ok: false, denied: true, at: now }
);
assert.deepStrictEqual(next, { phase: 'denied', fixAt: 0, fix: null });

next = api.locApply(
  { phase: 'pending', fixAt: 0, fix: null },
  { ok: false, denied: false, at: now }
);
assert.deepStrictEqual(next, { phase: 'unavailable', fixAt: 0, fix: null });

next = api.locApply(
  { phase: 'ok', fixAt: now - FIVE, fix: here },
  { ok: false, denied: true, at: now }
);
assert.deepStrictEqual(next, { phase: 'ok', fixAt: now - FIVE, fix: here });

next = api.locApply(
  { phase: 'ok', fixAt: now - FIVE, fix: here },
  { ok: false, denied: false, at: now }
);
assert.deepStrictEqual(next, { phase: 'ok', fixAt: now - FIVE, fix: here });

assert.ok(bundle.includes('visibilitychange'));
assert.ok(bundle.includes('pageshow'));
assert.ok(bundle.includes('persisted'));
assert.ok(bundle.includes('LOC_INTERVAL_MS'));
assert.ok(/maximumAge:\s*0/.test(bundle));
assert.ok(!bundle.includes('maximumAge:6e4'));
assert.ok(bundle.includes('},120)});!z&&Dt()}function recentEmpty()'));
assert.ok(bundle.includes('z?walkPaint():Dt()'));

console.log('loc refresh ok');
