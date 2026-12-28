// 1099 income, worked out both ways a lender may count it: filed tax returns with write-offs added back, and 12 months of bank statements.
(function(root){
const TAX=['profit','depreciation','home','amortization','meals','onetime'];
const num=v=>{const s=String(v??'').replace(/[$,\s]/g,'').replace(/^\((.*)\)$/,'-$1');const n=Number(s);return s!==''&&Number.isFinite(n)&&Math.abs(n)<=10000000?n:null;};
const text=v=>String(v??'').slice(0,20);
function months(now=new Date()){return Array.from({length:12},(_,i)=>{const d=new Date(now.getFullYear(),now.getMonth()-1-i,1);return {key:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),label:d.toLocaleDateString('en-US',{month:'long',year:'numeric'})};});}
function clean(s,oldProfit=''){
 const t=Array.isArray(s?.tax)?s.tax:[],m={};
 for(const [k,v] of Object.entries(s?.months||{}).slice(0,36))if(/^\d{4}-\d\d$/.test(k))m[k]={in:text(v?.in),out:text(v?.out)};
 return {tax:[0,1].map(i=>Object.fromEntries(TAX.map(k=>[k,text(t[i]?.[k]??(!s&&!i&&k==='profit'?oldProfit:''))]))),account:s?.account==='business'?'business':'personal',costs:text(s?.costs??'50'),own:text(s?.own??'100'),months:m,use:['tax','bank'].includes(s?.use)?s.use:''};
}
const year=t=>{const p=num(t.profit);return p===null?null:p+['depreciation','home','amortization'].reduce((n,k)=>n+Math.max(0,num(t[k])||0),0)-['meals','onetime'].reduce((n,k)=>n+Math.max(0,num(t[k])||0),0);};
// Two filed years are averaged. If the newer year is lower, the newer year is used by itself.
function tax(s){const [a,b]=s.tax.map(year);if(a===null)return {ready:false,monthly:0,why:''};if(b===null)return {ready:true,monthly:a/12,why:'Based on one filed year.'};return a<b?{ready:true,monthly:a/12,why:'Your newer year is lower, so lenders use that year.'}:{ready:true,monthly:(a+b)/24,why:'Average of both years.'};}
// Deposits, minus money that isn't income, divided by the months. Business accounts also take off business costs and any partner's share.
function bank(s,now){
 const list=months(now).map(m=>({...m,in:num(s.months[m.key]?.in),out:Math.max(0,num(s.months[m.key]?.out)||0)})),have=list.filter(m=>m.in!==null),kept=have.reduce((n,m)=>n+Math.max(0,m.in-m.out),0),pct=(v,d)=>{const n=num(v);return n===null?d:Math.min(100,Math.max(0,n));};
 const business=s.account==='business',share=business?(1-pct(s.costs,50)/100)*pct(s.own,100)/100:1,average=have.length?kept/have.length:0,high=have.length>3?have.filter(m=>m.in-m.out>average*2).map(m=>m.label):[];
 return {ready:have.length===12,count:have.length,average,monthly:average*share,share,business,high};
}
function result(s,now){const t=tax(s),b=bank(s,now),use=s.use==='bank'&&b.ready?'bank':s.use==='tax'&&t.ready?'tax':t.ready?'tax':b.ready?'bank':'';return {tax:t,bank:b,use,monthly:Math.max(0,use==='bank'?b.monthly:use==='tax'?t.monthly:0)};}
// Reads one statement: which month, total deposits, and deposits that usually are not income.
function read(source){
 const t=String(source).slice(0,400000).replace(/\s+/g,' '),money='\\$?\\s?([0-9]{1,3}(?:,[0-9]{3})*\\.[0-9]{2}|[0-9]+\\.[0-9]{2})',M='(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+\\d{1,2},?(?:\\s+\\d{4})?|\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}';
 const amount=x=>Number(x.replace(/,/g,'')),out={month:'',deposits:null,other:0};
 const span=new RegExp('('+M+')\\s*(?:-|–|—|to|through|thru)\\s*('+M+')','i').exec(t);
 if(span){const b=Date.parse(span[2].replace(/-/g,'/')),y=new Date(b).getFullYear();let a=Date.parse(/\d{4}|[/-]\d{2}$/.test(span[1])?span[1].replace(/-/g,'/'):span[1]+', '+y);if(a>b)a=Date.parse(span[1]+', '+(y-1));if(Number.isFinite(a)&&Number.isFinite(b)&&b-a<45*864e5&&b>=a){const d=new Date((a+b)/2);out.month=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}}
 const totals=[];
 for(const label of ['total deposits(?: and| &)?(?: other)?(?: additions| credits)?','deposits(?: and| &) (?:other )?(?:additions|credits)','total (?:additions|credits)','deposits ?/ ?credits']){for(const m of t.matchAll(new RegExp('\\b'+label+'\\s*[:+=]?\\s*(?:\\(?\\d{1,4}\\)?\\s+)?[+]?\\s*'+money,'gi')))totals.push(amount(m[1]));if(totals.length)break;}
 if(totals.length&&new Set(totals).size===1)out.deposits=totals[0];
 for(const m of t.matchAll(new RegExp('\\b(?:transfer from|zelle (?:payment )?from|venmo cashout|refund|reversal|returned item|loan (?:proceeds|advance)|cash advance)\\b.{0,90}?(?<![\\d,.])'+money,'gi')))out.other+=amount(m[1]);
 if(out.deposits!==null)out.other=Math.min(out.other,out.deposits);out.other=Math.round(out.other*100)/100;
 return out;
}
const api={clean,months,tax,bank,result,read,year};
if(typeof module!=='undefined'){module.exports=api;return;}
const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
api.mount=(host,{extract,changed,person})=>{
 let s=clean(),note='',busy=false,openMonths=false,openOff=[false,false];
 const taxYear=()=>root.PrepHubFileModel?.taxYear()||new Date().getFullYear()-1;
 const input=(name,value,label,place='')=>`<label>${label}<input data-si="${name}" inputmode="decimal" autocomplete="off" value="${String(value).replace(/[&"<>]/g,'')}" placeholder="${place}"></label>`;
 const off=[['depreciation','Depreciation','Line 13'],['home','Home office','Line 30'],['amortization','Amortization or casualty loss','Part V']],minus=[['meals','Meals you couldn’t deduct','Lowers it'],['onetime','One-time income','Lowers it']];
 function draw(){
  const y=taxYear();
  host.innerHTML=`<div class="si"><p class="si-lead">Lenders count 1099 income two ways. Fill in either one, or both, and see the difference.</p>
  <section><h3>1. Your tax returns</h3><p>What’s left after write-offs. Some write-offs get added back.</p><div class="si-two">${[0,1].map(i=>`<div><b>${y-i}</b>${input('tax.'+i+'.profit',s.tax[i].profit,'Net profit<small>Schedule C, line 31. Use a minus sign for a loss.</small>','Example: 38,000')}<details data-off="${i}" ${openOff[i]?'open':''}><summary>Add my write-offs</summary>${[...off,...minus].map(([k,l,h])=>input('tax.'+i+'.'+k,s.tax[i][k],l+'<small>'+h+'</small>')).join('')}</details></div>`).join('')}</div><div class="si-out" data-out="tax"></div></section>
  <section><h3>2. Your 12 months of bank statements</h3><p>Some programs count your deposits instead of your tax returns.</p><div class="si-pick"><span>Which account?</span><button type="button" data-si-account="personal" aria-pressed="${s.account==='personal'}">Personal</button><button type="button" data-si-account="business" aria-pressed="${s.account==='business'}">Business</button></div>${s.account==='business'?`<div class="si-two">${input('costs',s.costs,'Business costs (%)<small>Many lenders start at 50%.</small>')}${input('own',s.own,'Your share of the business (%)')}</div>`:''}
  <button type="button" class="sx-btn red" data-si-upload ${busy?'disabled':''}>${busy?'Reading…':'Upload my statements'}</button><input type="file" data-si-files accept="application/pdf,image/png,image/jpeg" multiple hidden><p class="si-note" role="status">${note||'We read the deposits for you and save each statement to My Documents. Check every number.'}</p>
  <details data-months ${openMonths?'open':''}><summary>Month by month</summary><div class="si-months"><span>Month</span><span>Deposits</span><span>Not income</span>${months().map(m=>`<b>${m.label}</b><input data-si="month.${m.key}.in" aria-label="${m.label} deposits" inputmode="decimal" value="${s.months[m.key]?.in||''}"><input data-si="month.${m.key}.out" aria-label="${m.label} deposits that are not income" inputmode="decimal" value="${s.months[m.key]?.out||''}">`).join('')}</div><p class="si-note">Not income: transfers between your accounts, refunds, loans and gifts.</p></details><div class="si-out" data-out="bank"></div></section><div data-out="use"></div></div>`;
  figures();
 }
 function figures(){
  const r=result(s),out=k=>host.querySelector(`[data-out="${k}"]`),b=r.bank;
  out('tax').innerHTML=r.tax.ready?`<strong>${usd(r.tax.monthly)} a month</strong><span>${r.tax.monthly<=0?'After write-offs, this shows no income to count.':r.tax.why}</span>`:'<span>Add your net profit to see this number.</span>';
  out('bank').innerHTML=b.count?`<strong>${usd(b.monthly)} a month</strong><span>${b.ready?'':`${b.count} of 12 months in. `}${usd(b.average)} average deposits${b.business?`, and ${Math.round(b.share*1000)/10}% of it counts.`:'.'}${b.high.length?` Expect questions about the bigger deposits in ${b.high.slice(0,3).join(', ')}.`:''}</span>`:'<span>Add your statements to see this number.</span>';
  out('use').innerHTML=r.use?`${r.tax.ready&&b.ready?`<div class="si-pick"><span>Use for my estimate</span><button type="button" data-si-use="tax" aria-pressed="${r.use==='tax'}">Tax returns</button><button type="button" data-si-use="bank" aria-pressed="${r.use==='bank'}">Bank statements</button></div>`:''}<p class="si-note"><b>Good to know:</b> This is an estimate. Bank statement programs are limited, and not every down payment assistance program works with them. A DPA specialist will go over which one fits you.</p>`:'';
 }
 const tell=()=>{figures();changed(s,result(s));};
 function set(path,value){const p=path.split('.');if(p[0]==='tax')s.tax[p[1]][p[2]]=text(value);else if(p[0]==='month')(s.months[p[1]]||={in:'',out:''})[p[2]]=text(value);else s[p[0]]=text(value);}
 host.addEventListener('input',e=>{const k=e.target.dataset.si;if(!k)return;set(k,e.target.value);tell();});
 host.addEventListener('focusout',e=>{const n=e.target.dataset?.si?num(e.target.value):null;if(n!==null&&!['costs','own'].includes(e.target.dataset.si))e.target.value=n.toLocaleString('en-US',{maximumFractionDigits:2});});
 host.addEventListener('toggle',e=>{const d=e.target.dataset;if(d.months!==undefined)openMonths=e.target.open;else if(d.off)openOff[d.off]=e.target.open;},true);
 host.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if(d.siAccount){s.account=d.siAccount;draw();changed(s,result(s));}else if(d.siUse){s.use=d.siUse;tell();}else if(d.siUpload!==undefined)host.querySelector('[data-si-files]').click();});
 host.addEventListener('change',async e=>{
  if(e.target.dataset.siFiles===undefined)return;e.stopPropagation();const files=[...e.target.files].slice(0,12),mine=s,who=person();if(!files.length)return;
  busy=true;const seen=months(),missed=[],unsaved=[];let got=0;
  for(const [n,file] of files.entries()){
   note=`Reading statement ${n+1} of ${files.length}…`;if(mine===s)draw();let found={month:'',deposits:null,other:0};
   try{found=read(await extract(file,()=>{}));}catch{/* they can type it */}
   const at=seen.findIndex(m=>m.key===found.month);
   if(at>=0&&found.deposits!==null){mine.months[found.month]={in:String(found.deposits),out:found.other?String(found.other):''};got++;}else missed.push(file.name.replace(/[&<>"]/g,''));
   try{await root.PrepHubFileDocs.addStatement(who,file,at,at>=0?seen[at].label:'');}catch(error){unsaved.push(error.message);}
   if(mine===s)changed(s,result(s));
  }
  busy=false;openMonths=true;note=[got?`${got} ${got===1?'statement':'statements'} read. Check the numbers below.`:'',missed.length?`We couldn’t read ${missed.join(', ')}. Type the numbers below.`:'',unsaved.length?`Not saved to My Documents: ${unsaved[0]}`:''].filter(Boolean).join(' ');if(mine===s)draw();
 });
 return {show(value,oldProfit){const next=value||clean(null,oldProfit);if(next!==s){s=next;note=busy?note:'';}draw();return s;}};
};
root.PrepHubSelfIncome=api;
})(typeof window!=='undefined'?window:globalThis);
