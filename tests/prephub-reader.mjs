import assert from 'node:assert/strict';
import { tidy, schema, KINDS } from '../supabase/functions/_shared/prephub-reader.mjs';
const b={kind:'pay_stub',sure:true,person:'Maria Lopez 123-45-6789',employer:'Sunshine Hospital',title:'',hired:'June 1',from:'2026-08-29',to:'2026-09-11',gross:'$2,250.30',ytd:'61191.81',frequency:'Bi-Weekly',year:'2026',wages:'',salary:'',business:'',profit:'',addback:'',versions:[],bureau:'',balance:'',debts:[]};
const r=tidy(b);assert.equal(r.person,'Maria Lopez');assert.equal(r.gross,'2250.3');assert.equal(r.hired,undefined);assert.equal(r.frequency,undefined);assert.equal(r.title,undefined);
const t=tidy({...b,kind:'tax_return',profit:'-69200',versions:['-69,200','-49,100']});assert.equal(t.profit,'-69200');assert.deepEqual(t.versions,['-49100']);
const c=tidy({...b,kind:'credit_report',debts:[{name:'Bank 123456789',type:'x',monthly:'',balance:'538',past_due:'',deferred:false},{name:'',type:'card',monthly:'1',balance:'',past_due:'',deferred:false}]});assert.equal(c.debts.length,1);assert.equal(c.debts[0].name,'Bank');assert.equal(c.debts[0].type,'loan');
assert.throws(()=>tidy({kind:'recipe'}));assert.deepEqual(schema.required,Object.keys(schema.properties));assert.equal(KINDS.length,9);console.log('reader ok');
