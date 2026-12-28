// Steps 5 and 6, worked out in the browser so an item checks off the moment it saves.
// The same rules run in the database, so every count agrees.
(function(root){
const DAY=864e5;
function taxYear(now=new Date()){const [y,m,d]=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(now).split('-').map(Number);return y-(m>4||m===4&&d>15?1:2);}
function file({people=[],files=[],checks={},report=null,now=Date.now()}={}){
  const year=taxYear(new Date(now)),who=people.length?people:[{id:null,mode:'w2',frequency:'biweekly',taxYear:year}];
  const mine=(p,c)=>files.filter(f=>f.personId===p.id&&f.category===c),slots=(p,c)=>new Set(mine(p,c).map(f=>f.slotId)).size;
  const at=l=>Math.max(0,...l.map(f=>Date.parse(f.savedAt)||now)),n=f=>Number((/:(\d{1,2})$/.exec(f.slotId)||[0,1])[1]);
  const each=(test,skip=()=>false)=>{const own=who.filter(p=>!skip(p));return own.length?own.every(test):null;};
  const boss=p=>p.mode==='self',old=(c,days)=>p=>mine(p,c).length>0&&at(mine(p,c))<now-days*DAY,stubs=p=>({weekly:5,semimonthly:2,monthly:1}[p.frequency]||3);
  const hasYear=y=>p=>mine(p,'tax').some(f=>(p.taxYear||year)-n(f)+1===y);
  const pay=p=>slots(p,'pay')>=stubs(p),bank=p=>slots(p,'bank')>=(p.bankMonths===12?12:2),twelve=who.filter(p=>p.bankMonths===12);
  const gifts=new Set(files.filter(f=>f.category==='gift'&&n(f)<=3).map(n)).size,src=checks.escrow?.src||'';
  const bankDone=each(p=>bank(p)&&!old('bank',60)(p));
  const items=[
    {k:'id',step:5,label:'Photo ID',done:each(p=>slots(p,'identity')>=1),go:'identity'},
    {k:'rep',step:5,label:'Credit report',done:!!report?.done,note:report?.note||'',go:'report',hint:'Upload it in Step 1, or it checks off when we pull your credit.'},
    {k:'pay',step:5,label:'Pay stubs',done:each(p=>pay(p)&&!old('pay',30)(p),boss),stale:!!who.some(p=>!boss(p)&&pay(p)&&old('pay',30)(p)),go:'pay',hint:'Your most recent 30 days.'},
    {k:'w2',step:5,label:'W-2s',done:each(p=>slots(p,'w2')>=2,boss),go:'w2',hint:'The last two years.'},
    {k:'t1',step:5,label:year+' tax return',done:each(hasYear(year)),go:'tax'},
    {k:'t2',step:5,label:(year-1)+' tax return',done:each(hasYear(year-1)),go:'tax',hint:'Filed a newer year too? You can add that one.'},
    {k:'bank',step:5,label:'Bank statements',done:bankDone,stale:!!who.some(p=>bank(p)&&old('bank',60)(p)),go:'bank',hint:twelve.length?`12 months, because they show your 1099 income. ${Math.min(...twelve.map(p=>slots(p,'bank')))} of 12 in.`:'Your last two months. Every page, even blank ones.'},
    {k:'escrow',step:6,label:'Escrow / earnest-money deposit',done:!!checks.escrow?.at,hint:'Usually 1% to 2% of the purchase price. It could be more. Example: on a $350,000 house, that’s $3,500 to $7,000. It shows the seller you’re serious, and it’s held in escrow and credited at closing.'},
    {k:'proof',step:6,label:'Deposit proof',done:src==='gift'?gifts===3:src==='mine'&&(files.some(f=>f.category==='deposit'&&n(f)===1)||bankDone===true)},
    {k:'appraisal',step:6,label:'Appraisal',done:!!checks.appraisal?.at,hint:'Your lender’s check on what the home is worth.'},
    {k:'inspection',step:6,label:'Home inspection',done:!!checks.inspection?.at,hint:'A professional checks the home’s condition for you.'},
    {k:'cushion',step:6,label:'Extra cushion',done:!!checks.cushion?.at,hint:'For small surprises along the way.'}
  ].filter(i=>i.done!==null);
  return {items,src,gifts:i=>files.some(f=>f.category==='gift'&&n(f)===i),deposit:files.some(f=>f.category==='deposit'&&n(f)===1),wire:files.some(f=>f.category==='deposit'&&n(f)===2),bankDone:bankDone===true};
}
const api={file,taxYear};if(typeof module!=='undefined')module.exports=api;else root.PrepHubFileModel=api;
})(typeof window!=='undefined'?window:globalThis);
