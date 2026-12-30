import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
const read = f => readFileSync(new URL('../'+f, import.meta.url), 'utf8');

function page({session=null, known=null, codeOk=true}={}) {
  const calls=[], nodes=new Map();
  const make=id=>({id,hidden:false,textContent:'',value:'',children:[],on:{},style:{},classList:{add(){},remove(){},toggle(){}},dataset:{},add(){},querySelectorAll:()=>[],
    elements:{namedItem:()=>make('f')},addEventListener(t,f){this.on[t]=f;},append(...c){this.children.push(...c);},before(n){nodes.set(n.id,n);},
    replaceChildren(){},setAttribute(){},remove(){nodes.delete(this.id);},focus(){},querySelector:()=>make('q'),scrollIntoView(){}});
  const el=id=>{if(id==='application-code')return nodes.get(id)||null;if(!nodes.has(id))nodes.set(id,make(id));return nodes.get(id);};
  const client={auth:{onAuthStateChange(){},getSession:async()=>({data:{session}}),
    verifyOtp:async a=>{calls.push(['verify',a]);return codeOk?{data:{session:{access_token:'t'}}}:{data:{},error:Error('bad')};}},rpc:async()=>({})};
  const url=new URL('https://www.dpahelpcenter.com/application/?lead=DPA-1');
  const ctx={URL,URLSearchParams,FormData:class{},Option:class{},setTimeout,console,crypto:globalThis.crypto,location:url,history:{replaceState(){}},
    window:{supabase:{createClient:()=>client},addEventListener(){}},
    document:{getElementById:el,querySelector:el,createElement:t=>make(t),createTextNode:t=>make(t),visibilityState:'visible',addEventListener(){}},
    localStorage:{getItem(){},setItem(){}},sessionStorage:{getItem:()=>known&&JSON.stringify(known)},
    fetch:async(u,o)=>{const b=JSON.parse(o.body);calls.push([b.action,b]);
      if(b.action==='start_intake')return{ok:true,json:async()=>({ok:true,startId:'s1'})};
      if(b.action==='redeem_start')return{ok:true,json:async()=>({leadId:'lead-1'})};
      return{ok:false,json:async()=>({error:'End of test'})};}};
  vm.runInNewContext(read('application/application.js'),ctx);
  return {calls,el,nodes};
}
const tick=()=>new Promise(r=>setTimeout(r,20));
const known={firstName:'Ann',lastName:'Lee',email:'ann@example.com',phone:'3055550123'};

test('someone known who needs to confirm never sees the form, only a code box',async()=>{
  const p=page({known}); await tick();
  assert.equal(p.calls[0][0],'start_intake'); assert.equal(p.calls[0][1].state,'FL'); assert.equal(p.calls[0][1].lastName,'Lee');
  assert.equal(p.el('application-start').hidden,true);
  assert.match(p.el('opening').textContent,/code we sent to a•••@example\.com/);
  const form=p.nodes.get('application-code'); form.children[0].children[0].value='123 456';
  await form.on.submit({preventDefault(){}});
  assert.equal(p.calls[1][1].token,'123456'); assert.equal(p.calls[2][1].startId,'s1');
  assert.equal(p.calls[3][0],'load'); assert.equal(p.calls[3][1].leadId,'lead-1');
});
test('a wrong code opens nothing',async()=>{
  const p=page({known,codeOk:false}); await tick();
  await p.nodes.get('application-code').on.submit({preventDefault(){}});
  assert.equal(p.calls.some(c=>['redeem_start','load'].includes(c[0])),false);
});
test('another person signed in on the same phone is never opened',async()=>{
  const p=page({known,session:{access_token:'x',user:{email:'other@example.com'}}}); await tick();
  assert.equal(p.calls.some(c=>c[0]==='load'),false);
});
test('the same person already signed in goes straight in',async()=>{
  const p=page({known,session:{access_token:'x',user:{email:'Ann@example.com'}}}); await tick();
  assert.deepEqual(p.calls.map(c=>c[0]),['load']);
});
test('both ways off the results page use the same one-tap start, and the score uses the answers just given',()=>{
  assert.match(read('index.html'),/dpaStartApplication=function\(\)\{\s*window\.DpaHomeBooking\.apply\(/);
  assert.match(read('assets/home-booking.js'),/a\.onclick = \(\) => \{[^}]*apply\(who\)/);
  assert.match(read('supabase/functions/home-booking/index.ts'),/Math\.min\(Number\(lead\.current_readiness_score\)/);
  assert.doesNotMatch(read('index.html'),/questions to go|MATCH PROGRESS/);
});
test('a visitor we cannot place is asked for an email, never for a lead form',async()=>{
  for(const session of [null,{access_token:'x',user:{email:'other@example.com'}}]){
    const p=page({session}); await tick();
    assert.equal(p.el('application-start').hidden,true); assert.equal(p.el('application-resume').hidden,false);
    assert.match(p.el('opening').textContent,/Enter the email you gave us/);
  }
  assert.match(read('application/index.html'),/id="application-start" method="post" hidden/);
});
