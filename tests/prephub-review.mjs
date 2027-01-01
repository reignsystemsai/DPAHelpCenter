import assert from 'node:assert/strict';
import { decide, schema } from '../supabase/functions/_shared/prephub-review.mjs';
const ask={id:'child_support',about:'debt',title:'Child support comes out of your pay',found:'Your August 14 pay stub takes out $312 for child support. Is that still going on?',why:'A lender counts it with your debt.',fix:'Add the court order.',docs:['2']};
const go=(x,o={})=>decide({known:[],settled:[],ask:[],...x},{docs:4,open:['paychg:2026-06-25','w2gap:2025','old:2026-09-11'],...o});
assert.deepEqual(go({ask:[ask]}).ask[0].docs,[2]);assert.equal(go({ask:[ask,ask]}).ask.length,1);
// Underwriter territory, private things, promises and made-up documents never reach the buyer.
for(const found of ['We see a $2,000 deposit. What is it?','Are you a U.S. citizen right now?','You are approved. Can you confirm that?'])assert.equal(go({ask:[{...ask,found}]}).ask.length,0,found);
assert.equal(go({ask:[{...ask,docs:['9']}]}).ask.length,0);assert.equal(go({ask:[1,2,3,4,5].map(n=>({...ask,id:'abc'+'xyzvw'[n-1]}))}).ask.length,3);
// Only a question that was really on the list, with a real document behind it, can be taken off. Conflicts always stay.
const s=(key,docs=['1'])=>go({settled:[{key,because:'Your promotion letter explains it.',docs}]}).settled.length;
assert.equal(s('paychg:2026-06-25'),1);assert.equal(s('w2gap:2025'),0);assert.equal(s('made:up'),0);assert.equal(s('old:2026-09-11',[]),0);
assert.deepEqual(go({known:[{say:'Your letter explains why your pay changed in June.',docs:['3']},{say:'You are approved for this home.',docs:['1']}]}).known.length,1);
const c=(key,say)=>go({clue:[{key,say,docs:['2']}]}).clue.length;assert.equal(c('w2gap:2025','Your tax return lists W-2s that add up to $42,490, but the wages line says $102,490.'),1);assert.equal(c('made:up','Your tax return lists W-2s that add up to less.'),0);assert.equal(c('w2gap:2025','Is this a mistake on your tax return?'),0);
assert.deepEqual(go(null),{known:[],settled:[],clue:[],ask:[]});assert.deepEqual(schema.required,Object.keys(schema.properties));console.log('review ok');
