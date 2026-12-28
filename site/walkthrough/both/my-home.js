// My home purchase, on My PREPHUB. Shows once a realtor has started working on this buyer's purchase. Same page, same messages the realtor sees.
(()=>{
const API=window.FT_OFFER||'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/ft-offer',sample=window.PREPHUB_HOME_SAMPLE||'';
const intro=document.querySelector('[data-panel="overview"] .intro');if(!intro)return;
const style=document.createElement('style');
style.textContent=`#my-home{background:#021124;color:#fff;border-radius:4px;padding:24px 26px;margin:20px 0 22px}#my-home small{display:block;font-size:12px;letter-spacing:.14em;margin-bottom:9px;color:#fff}#my-home h2{margin:0 0 10px!important;color:#fff!important;font-size:30px;font-weight:400;letter-spacing:-.035em;line-height:1.2}#my-home p{margin:0;color:#fff!important;font-size:17px;line-height:1.5;overflow-wrap:anywhere}#my-home a{display:inline-flex;align-items:center;min-height:46px;margin-top:16px;border-radius:3px;background:#d22630;color:#fff;font-size:16px;padding:10px 18px;text-decoration:none}#my-home a:focus-visible{outline:2px solid #fff;outline-offset:3px}`;
document.head.append(style);let shown='';
async function look(){
  if(document.hidden)return;let who={};
  if(sample)who={k:sample};else{const client=window.PrepHubAccount;if(!client)return;await window.PrepHubAccountReady?.catch?.(()=>{});const session=(await client.auth.getSession()).data.session;if(!session){document.getElementById('my-home')?.remove();shown='';return;}who={prephub:session.access_token};}
  const r=await fetch(API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'my_home',...who})}).then(x=>x.ok?x.json():null).catch(()=>null),h=r?.home;if(!r)return;
  const now=JSON.stringify(h);if(now===shown)return;shown=now;document.getElementById('my-home')?.remove();if(!h)return;
  const box=document.createElement('section'),put=(tag,text)=>{const x=document.createElement(tag);x.textContent=text;box.append(x);return x;};box.id='my-home';
  put('small','MY HOME PURCHASE');put('h2',h.sign?'You have something to sign':h.note?'Message from '+h.from:'Your home purchase');
  put('p',h.note?h.note.body:h.tour?'Your showings, steps and messages are all in one place.':'Your steps, documents and messages are all in one place.');
  const a=put('a',h.sign?'Read and sign':h.note?'Read and reply':'Open my home purchase');a.href=sample?'/deal/'+new URL(h.page).search:h.page;
  intro.after(box);
}
look();setInterval(look,sample?4000:30000);document.addEventListener('visibilitychange',look);
})();
