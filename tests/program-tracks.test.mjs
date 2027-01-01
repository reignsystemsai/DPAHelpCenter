import test from 'node:test'; import assert from 'node:assert/strict'; import { keep, move, inL, inDays, road, maps, TRACKS, has, count, settle, inWho, once } from '../manager/program-tracks.mjs';
const x = { track: 'local', city: 'Fort Lauderdale', came: '2026-12-27T15:00:00Z', bucket: 'cherry', programs: [{ slug: 'a' }, { slug: 'b', later: true }], score: 640, saved: '10000-15000', pay: 'w2', income: 80000, gap: 0 };
test('filters', () => { assert(keep(x, {})); assert(keep(x, { program: 'a' })); assert(!keep(x, { program: 'b' })); assert(keep(x, { saved: '5000-10000' })); assert(!keep(x, { saved: '20000-30000' })); assert(keep({ ...x, saved: null }, { saved: 'ask' })); assert(!keep(x, { pay: '1099' })); assert(!keep(x, { income: '90000' })); assert(!keep(x, { score: '660' })); });
test('city', () => { assert(inL(x, 'All Florida')); assert(inL(x, 'c:Fort Lauderdale')); assert(!inL(x, 'c:Miami')); assert(inL(x, 'Fort Lauderdale area')); });
test('days', () => { const now = +new Date('2026-12-28T20:00:00'); const d = s => ({ came: new Date(s) }); assert(inDays(d('2026-12-28T09:00:00'), '0', now)); assert(!inDays(d('2026-12-27T09:00:00'), '0', now)); assert(inDays(d('2026-12-27T09:00:00'), '1', now)); assert(!inDays(d('2026-12-28T09:00:00'), '1', now)); assert(inDays(d('2026-09-22T09:00:00'), 'all', now)); assert(!inDays(d('2026-09-22T09:00:00'), '29', now)); });
test('next step', () => { assert.match(move(x), /Call now/); assert.match(move({ ...x, gap: 1000 }), /\$1,000 short/); });
test('road to closing', () => { const c = i => ({ id: i }), r = road([c(1), c(2), c(3), { id: 4, app: 'started' }], [{ ids: [1, 9], la: true, wf: { titlePhone: '305', loanStatus: 'Underwriting' }, stg: '' }, { ids: [2], wf: { titlePhone: 'Pending' } }, { ids: [3], stg: 'Closed Date', la: true, wf: { fundingStatus: 'Funded' } }]); assert.deepEqual(r, { app: 3, lender: 2, price: 2, under: 2, realtor: 2, shown: 2, deal: 2, escrow: 2, title: 1, home: 0, look: 2, clear: 1, done: 1 }); });
test('every light runs on a drawn line', () => {
globalThis.window = {};
// walk a path into dense points; every light point must sit within 1px of some drawn wire
const pts=d=>{const o=[];let x=0,y=0;for(const [,c,a] of d.matchAll(/([MVHL])([-\d. ]+)/g)){const n=a.trim().split(/\s+/).map(Number);let X=x,Y=y;if(c==='V')Y=n[0];else if(c==='H')X=n[0];else[X,Y]=n;if(c!=='M'){const k=Math.max(1,Math.ceil(Math.hypot(X-x,Y-y)/3));for(let i=0;i<=k;i++)o.push([x+(X-x)*i/k,y+(Y-y)*i/k])}x=X;y=Y}return o};
const B=['cherry','ask','savings','price','taxes','job','income','info'],a=[];let id=0;
for(const t of TRACKS.map(q=>q[0]))for(const b of B)for(const app of [null,'submitted'])a.push({id:++id,track:t,bucket:b,app,approved:b==='cherry'&&!!app,programs:[]});
a.push({id:999,track:'unsure',bucket:'score',blocks:['score','ask'],programs:[]});
window.mbPeople=()=>a.filter(x=>x.approved).map(x=>({id:x.id,la:1,wf:{appraisalStatus:'ordered'}}));
let bad=0,n=0;
for(const [name,set] of [['full',a],['one each',a.filter(x=>x.id%7===0)]])for(const k of [null,...TRACKS.map(q=>q[0])])for(const svg of maps(k?set.filter(x=>x.track===k):set,k).split('</svg>').slice(0,2)){
 const w=[...svg.matchAll(/class="w[^"]*" d="([^"]+)"/g)].flatMap(m=>pts(m[1])),key=new Set(w.map(p=>Math.round(p[0]/4)+','+Math.round(p[1]/4))),near=p=>{const X=Math.round(p[0]/4),Y=Math.round(p[1]/4);for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)if(key.has((X+i)+','+(Y+j)))return 1;return 0};
 for(const m of svg.matchAll(/animateMotion path="([^"]+)"/g)){n++;const off=pts(m[1]).filter(p=>!near(p));if(off.length){bad++;console.log(name,k||'overview','off line at',off[0])}}}
assert(n > 100); assert.equal(bad, 0);
});
test('problems fill, people count once', () => { globalThis.window = {}; const a = [{ bucket: 'taxes', blocks: ['taxes', 'job'] }, { bucket: 'job', blocks: ['job'] }, { bucket: 'cherry', blocks: [] }]; assert.equal(count(a, 'job'), 2); assert.equal(count(a, 'taxes'), 1); assert(has(a[2], 'cherry')); assert(!has(a[0], 'cherry')); });

test('ready means money saved', () => { const b = (blocks, ready, saved) => settle({ bucket: blocks[0] || 'cherry', blocks, ready, saved, score: 650, track: 'local' });
  assert.equal(b([], 100, '10000-15000').bucket, 'cherry'); assert.equal(b(['price'], 100, '10000-15000').bucket, 'cherry'); assert.equal(b(['ask'], 100).bucket, 'ask'); assert.deepEqual(b(['price', 'ask'], 100).blocks, ['ask', 'price']); assert.equal(b(['price', 'ask'], 75).bucket, 'price'); assert.equal(b(['savings'], 100, '0').bucket, 'savings'); assert.equal(b(['taxes', 'ask'], 100).bucket, 'taxes');
  assert.match(move({ bucket: 'cherry', app: 'submitted', credit_ok: true }), /Pull their credit/); assert.match(move({ bucket: 'cherry', app: 'submitted' }), /permission in writing/); });
test('test clients stay out of the counts', () => { assert(!inWho({ test: true }, 'all')); assert(!inWho({ test: true }, 'open')); assert(inWho({ test: true }, 'test')); assert(inWho({ archived: true }, 'all')); });
test('statewide', () => { const l = (city, zip, w) => assert(inL({ city, zip }, w), city + ' ' + w); l('Pompano', '33060', 'c:Pompano Beach'); l('Orlando Florida', '32730', 'c:Orlando'); l('West Palm Beach', '33405', 'Palm Beach area'); l('Naples', '34116', 'Southwest Florida area'); l('Melbourne', '32934', 'Space Coast area'); l('Pensacola', '32501', 'Panhandle area'); l('Ocala', '34470', 'Gainesville and Ocala area'); l('North Lauderdale', '33068', 'Fort Lauderdale area'); });
test('one person counts once', () => { const p = (id, first, phone, came, archived) => ({ id, first, last: 'B', phone, came, archived }), ids = a => once(a).map(x => x.id);
  assert.deepEqual(ids([p(1, 'Kay', '(305) 555-0100', '2026-12-01'), p(2, 'kay', '+13055550100', '2026-12-05'), p(3, 'Ann', '3055550100', '2026-12-05'), p(4, 'Kay', '', '2026-12-05'), p(5, 'Kay', '', '2026-12-05')]), [2, 3, 4, 5]);
  assert.deepEqual(ids([p(1, 'Kay', '3055550100', '2026-12-01', false), p(2, 'Kay', '3055550100', '2026-12-05', true)]), [1]); });
test('credit stays until the report is reviewed', () => { globalThis.window = { mbPeople: () => [{ id: 1, rc: 1 }, { id: 2, rc: 1, rv: 1 }] };
  const a = [{ id: 1, bucket: 'ask', blocks: ['ask'] }, { id: 2, bucket: 'ask', blocks: ['ask'] }, { id: 3, bucket: 'taxes', blocks: ['taxes'] }, { id: 4, bucket: 'cherry', blocks: [] }]; assert.equal(count(a, 'credit'), 2); assert(!has(a[1], 'credit')); assert(!has(a[3], 'credit')); });

import { forProgram } from '../manager/program-tracks.mjs';
test('inside a program, Ready means ready for that program', () => { const x = { bucket: 'cherry', blocks: [], programs: [{ slug: 'zero', miss: [] }, { slug: 'city', miss: ['confirm'] }, { slug: 'tampa', miss: ['over'] }, { slug: 'hero', miss: ['savings'], need: 5000 }] };
  assert.equal(forProgram(x, 'zero').bucket, 'cherry'); assert.equal(forProgram(x, 'city').bucket, 'confirm'); assert.equal(forProgram(x, 'tampa').bucket, 'none'); assert.deepEqual([forProgram(x, 'hero').bucket, forProgram(x, 'hero').need], ['savings', 5000]); });
