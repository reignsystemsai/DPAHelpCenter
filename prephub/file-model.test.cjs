const m0=require('./file-model.js');
const assert=require('node:assert/strict'),{file,taxYear}=require('./file-model.js');
const now=Date.parse('2026-12-28T15:00:00Z'),p={id:'p',mode:'w2',frequency:'biweekly',taxYear:2025},day=n=>new Date(now-n*864e5).toISOString();
const doc=(category,n,ago=0)=>({personId:'p',category,slotId:category+':'+n,savedAt:day(ago)}),run=(files,checks={},people=[p])=>file({people,files,checks,now}),done=(r,k)=>r.items.find(i=>i.k===k)?.done;
assert.deepEqual(['2026-12-28T00:00Z','2027-04-15T15:00Z','2027-04-16T15:00Z'].map(d=>taxYear(new Date(d))),[2025,2025,2026]);
assert.equal(run([]).items.length,12);assert.equal(run([]).items.filter(i=>i.done).length,0);
assert.equal(done(run([doc('pay',1),doc('pay',2)]),'pay'),false);assert.equal(done(run([1,2,3].map(n=>doc('pay',n))),'pay'),true);
const old=run([1,2,3].map(n=>doc('pay',n,31)));assert.equal(done(old,'pay'),false);assert.equal(old.items.find(i=>i.k==='pay').stale,true);
assert.equal(done(run([doc('tax',1)]),'t1'),true);assert.equal(done(run([doc('tax',1)]),'t2'),false);
const gift={escrow:{at:day(0),src:'gift'}};assert.equal(done(run([doc('gift',1),doc('gift',2)],gift),'proof'),false);assert.equal(done(run([1,2,3].map(n=>doc('gift',n)),gift),'proof'),true);
const mine={escrow:{at:day(0),src:'mine'}};assert.equal(done(run([doc('bank',1),doc('bank',2)],mine),'proof'),true);assert.equal(done(run([doc('bank',1)],mine),'proof'),false);assert.equal(done(run([doc('deposit',1)],mine),'proof'),true);
assert.equal(run([],{},[{...p,mode:'self'}]).items.length,10);
assert.equal(done(run([doc('identity',1)],{},[p,{...p,id:'q'}]),'id'),false);
{const p=[{id:'z',mode:'self',taxYear:2025,bankMonths:12}],f=n=>Array.from({length:n},(_,i)=>({personId:'z',category:'bank',slotId:'bank:'+(i+1),savedAt:new Date().toISOString()})),get=n=>m0.file({people:p,files:f(n)}).items.find(i=>i.k==='bank');if(get(11).done||!get(12).done||!/11 of 12/.test(get(11).hint))throw Error('12 statements for 1099 bank statement income');}
console.log('file model ok');
