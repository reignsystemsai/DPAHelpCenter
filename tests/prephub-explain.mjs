import assert from 'node:assert/strict';
import { decide, schema, clean } from '../supabase/functions/_shared/prephub-explain.mjs';
const d=(x,o={})=>decide({answer:'',document:'',reply:'Thanks.',why:'',...x},{kind:'w2gap',codes:['jobnow','jobold'],again:false,today:new Date('2027-01-01T12:00:00Z'),...o});
assert.equal(d({result:'answer',answer:'jobold'}).a,'jobold');assert.equal(d({result:'answer',answer:'made_up'}).v,'specialist');
assert.equal(d({result:'solved'}).v,'specialist');assert.equal(d({result:'solved'},{kind:'low'}).v,'solved');
assert.equal(d({result:'document',document:'Divorce papers'}).doc,'Divorce papers');assert.equal(d({result:'document'}).v,'specialist');
assert.equal(d({result:'unclear',reply:'Which job?'}).v,'unclear');assert.equal(d({result:'unclear',reply:'Which job?'},{again:true}).v,'specialist');
assert.equal(d({result:'solved',reply:'Good news, you’re approved!'},{kind:'low'}).v,'specialist');
assert.equal(d({result:'answer',answer:'2023-06-05'},{kind:'start',codes:['date']}).a,'2023-06-05');assert.equal(d({result:'answer',answer:'2023-06'},{kind:'start',codes:['date']}).v,'unclear');assert.equal(d({result:'answer',answer:'2029-06-05'},{kind:'start',codes:['date']}).v,'unclear');assert.equal(d({result:'answer',answer:'2023-02-31'},{kind:'start',codes:['date']}).v,'unclear');
assert.match(d({result:'nonsense'}).reply,/specialist will look/);assert.equal(clean('my ssn is 123-45-6789'),'my ssn is [number removed]');assert.deepEqual(schema.required,Object.keys(schema.properties));{const today=new Date('2027-01-01T12:00:00Z'),b={document:'',reply:'Thank you.',why:''};assert.equal(decide({...b,result:'answer',answer:'2027-02-01'},{kind:'back',codes:['date','unsure'],again:false,today}).a,'2027-02-01');assert.equal(decide({...b,result:'answer',answer:'unsure'},{kind:'back',codes:['date','unsure'],again:false,today}).a,'unsure');assert.equal(decide({...b,result:'answer',answer:'2027-02-01'},{kind:'start',codes:['date'],again:false,today}).v,'unclear');assert.equal(decide({...b,result:'solved',answer:''},{kind:'paychg',codes:['hours'],again:false,today}).v,'solved');}
console.log('explain ok');
