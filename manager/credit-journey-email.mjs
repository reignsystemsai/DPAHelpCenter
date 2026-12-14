import { escapeDpaEmail as esc } from './dpa-email-brand.mjs';
import { isLiveCreditButton } from './credit-journey-links.mjs';

const navy='#07122B', red='#D22630', ink='#1D2640', muted='#4A5573', line='#E3E9F4', paper='#F4F7FC';
const serif="'Playfair Display',Georgia,serif", sans="Inter,Arial,sans-serif";
const table='role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
const paid={
  'paid-self':['Instant Credit Prep Plan','$49.97','Roadmap + checklist','Start Instant Credit Prep Plan'],
  'paid-review':['Credit Review + Plan','$97','A person reviews it with you','Start Credit Review + Plan'],
  'paid-full':['Credit Pathway','$249','Guided path to your first home','Start Credit Pathway'],
  'paid-sweep':['Credit Sweep + Tradeline','$699','Specialist review · disputes via our credit partner','Start Credit Sweep'],
};

const welcome=id=>id.startsWith('all-day-0-email');
const complete=id=>['a-100-email','b-100-email','c-100-email','handoff-100-email'].includes(id);
const decision=id=>['d-day-2-email','s-any-day-email-4'].includes(id);
const headings={
  'd-day-14-email':'Your 3 options','a-day-2-email':'Your plan request is in','a-day-10-email':'Quick check-in',
  'c-day-5-email':'What to fix first','n-day-5-email':'Your plan is waiting','n-day-14-email':'Your plan is saved',
  'd-day-10-email':'Which path fits you?','a-day-5-email':'Your plan, explained','c2-day-7-email':'You’re one step away',
};
const steps=['Gather My Three Credit Reports','My Free Homebuyer Credit Analysis','Start My Disputes','Track Your Progress'];
const currentStep={'c-day-2-email':1,'c-day-3-email':2,'c2-day-3-email':2,'c-day-5-email':3,'c-day-7-email':4,'s-any-day-email-3':1};
const bold=value=>esc(value).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
const paragraphs=(body,align='left')=>body.split(/\n\s*\n/).filter(Boolean).map(p=>
  `<p style="margin:0 0 13px;text-align:${align};">${bold(p).replace(/\n/g,'<br>')}</p>`).join('');
const kicker=text=>`<p style="margin:14px 0 8px;color:${red};font-size:11px;letter-spacing:2px;font-weight:800;">${esc(text)}</p>`;
const safe=value=>{
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}
  catch{return '';}
};
const score=(value,caption='')=>{
  const pct=Math.min(100,Math.max(0,Number(value)||0));
  return `<table ${table}><tr><td align="center" style="padding:0 0 11px">
    <div style="font:700 61px/1.05 ${serif};color:${navy};">${pct}%</div>
    <table role="presentation" width="246" cellspacing="0" cellpadding="0" style="width:100%;max-width:246px;margin:6px auto 10px;background:${line};border-radius:6px;"><tr>
      <td width="${pct}%" height="6" bgcolor="${red}" style="border-radius:6px;font-size:0;">&nbsp;</td>
      ${pct<100?`<td width="${100-pct}%" height="6" style="font-size:0;">&nbsp;</td>`:''}
    </tr></table>${caption?esc(caption):''}</td></tr></table>`;
};
const checklist=(items,active)=>`<table ${table} style="border:1px solid ${line};border-radius:10px;margin:0 0 12px;border-collapse:separate;">
 ${items.map((step,i)=>`<tr><td style="padding:9px 10px;${i?'border-top:1px solid '+line+';':''}${i+1===active?'background:#FDF4F5;font-weight:700;':''}">
 <span style="display:inline-block;text-align:center;width:22px;border-radius:22px;line-height:22px;font-size:12px;font-weight:700;margin-right:8px;background:${i+1===active?red:i+1<active?navy:paper};color:${i+1<=active?'white':navy};">${i+1<active?'✓':i+1}</span>${esc(step)}</td></tr>`).join('')}</table>`;

export function renderCreditJourneyEmail(copy,publisher) {
  const id=copy.t.id;
  const first=copy.firstName||'Homebuyer';
  const title=welcome(id)?`${first}, you’re not denied. You’re just a little unprepared.`:complete(id)?'Credit complete':
    id==='handoff-application-submitted-email'?`Congratulations, ${first}`:headings[id]||copy.subject;
  const links=copy.actions.flatMap(action=>{
    const url=isLiveCreditButton(action.url)?safe(action.url):'';
    return url?[{...action,url,label:paid[action.kind]?.[3]||action.label}]:[];
  });
  const plans=links.filter(action=>paid[action.kind]);
  const dates=decision(id)?links.filter(action=>/^outside-/.test(action.kind)):[];
  const start=welcome(id)?links.find(action=>action.label==='Open your plan'):null;
  const remainder=links.filter(action=>!plans.includes(action)&&!dates.includes(action)&&action!==start);
  const primary=plans.find(action=>action.kind==='paid-sweep')||remainder[0]||plans[0];
  const button=(a,compact=false)=>`<table ${table} style="margin:0 0 ${compact?0:10}px;border-collapse:separate;">
    <tr><td align="center" bgcolor="${a===primary?red:'white'}" style="border:1px solid ${a===primary?red:navy};border-radius:10px;">
    <a href="${esc(a.url)}" style="font:700 15px/1.35 ${sans};padding:13px 8px;display:block;color:${a===primary?'white':navy};text-decoration:none;border-radius:10px;">${esc(a.label)}</a></td></tr></table>`;
  const cards=plans.length?`<table ${table} style="table-layout:fixed;margin:0 0 5px;">
  ${plans.reduce((rows,action,i)=>{
    if(i%2===0)rows.push([]);
    rows.at(-1).push(action);
    return rows;
  },[]).map(row=>`<tr>${row.map(a=>{
    const [name,price,desc]=paid[a.kind];
    return `<td class="credit-plan-cell" width="50%" valign="top" style="padding:0 4px 9px;"><table ${table}
      style="background:#FFFFFF;border:1px solid ${line};border-radius:10px;border-collapse:separate;">
      <tr><td style="padding:11px;color:${navy};"><strong>${name}</strong>
      <div style="font:700 20px/1.25 ${serif};color:${red};margin:4px 0;">${price}</div>
      <p style="margin:0 0 10px;color:${muted};font-size:13px;line-height:1.45;">${desc}</p>${button(a,true)}</td></tr></table></td>`;
  }).join('')}</tr>`).join('')}</table>`:'';
  let content='';
  if(welcome(id)){
    const offers={FL:['$35,000','Florida Hometown Heroes'],GA:['$12,500','Georgia Dream PEN/CHOICE']};
    const offer=offers[copy.state];
    content=score(copy.readiness,'Your homebuyer readiness score.')+
      `<p style="text-align:center;margin:0 0 6px;"><strong>You’re closer than you think.</strong></p>
      ${start?`<p style="text-align:center;margin:0 0 19px;"><a href="${esc(start.url)}" style="font-weight:700;color:${red};">Open your plan →</a></p>`:''}
      <div style="text-align:center;padding:17px 0;border-top:1px solid ${line};border-bottom:1px solid ${line};">
      ${offer?`${kicker('UP TO')}<div style="font:700 43px/1.1 ${serif};color:${navy};">${offer[0]}</div>
      <div>toward your down payment / closing costs</div><div style="font-size:12px;color:${muted};margin-top:4px;">${offer[1]} · For those who qualify</div>`:
      '<strong>Down payment assistance starts here</strong><div>Tell us your state in PREPHUB to see what you could qualify for.</div>'}</div>
      <div style="text-align:center;">${kicker('YOUR FIRST 3 STEPS')}</div>${checklist(steps.slice(0,3),0)}`;
  }else{
    if(complete(id))content+=score(100);
    content+=paragraphs(copy.body,complete(id)?'center':'left');
    if(decision(id))content+=kicker('1 · GET HELP FROM OUR TEAM');
    content+=cards;
    if(dates.length)content+=kicker('2 · I ALREADY HAVE A CREDIT PLAN')+
      '<p style="margin:0 0 10px;">When do you expect it to be done? We’ll check back then.</p>'+
      `<table ${table}><tr>${dates.map(a=>`<td width="25%" style="padding:0 3px 0 0;">${button(a,true)}</td>`).join('')}</tr></table>`+
      kicker('3 · I’LL DO IT MYSELF');
    if(id==='a-day-2-email')content+=checklist(['Request received','Our team reaches out within 1 business day','Your plan begins'],2)+
      '<p style="margin:0 0 13px;">Nothing is charged until you confirm with our team.</p>';
    if(currentStep[id])content+=checklist(steps,currentStep[id])+
      `<p style="margin:0 0 9px;text-align:right;color:${muted};font-size:12px;">Credit · step ${currentStep[id]} of 4</p>`;
  }
  content+=remainder.map(a=>button(a)).join('');
  if(welcome(id))content+=`<p style="font-size:12px;color:${muted};text-align:center;margin:0 0 14px;">Free · takes a few minutes</p>
    ${paragraphs('Every step gets you closer to the keys to your first home.','center')}
    <p style="font-size:11px;color:${muted};text-align:center;">Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.</p>`;
  const business=publisher.business||'DPA Help Center';
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>@media(max-width:480px){.credit-plan-cell{display:block!important;width:100%!important;box-sizing:border-box!important;padding-left:0!important;padding-right:0!important}}</style></head>
  <body style="margin:0;background:${paper};"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${esc(copy.preview||'')}</div>
  <table ${table} bgcolor="${paper}"><tr><td align="center" style="padding:14px 10px 20px;">
  <table ${table} bgcolor="#FFFFFF" style="max-width:600px;border:1px solid ${line};border-radius:10px;border-collapse:separate;">
  <tr><td bgcolor="${navy}" style="padding:18px;border-radius:9px 9px 0 0;color:#FFFFFF;">
    <div style="font:800 12px/1.4 ${sans};letter-spacing:2.8px;">${welcome(id)?'WELCOME TO PREP':'DPA HELP CENTER · PREP'}<span style="color:${red};">HUB</span></div>
    ${welcome(id)?`<div style="font:12px/1.4 ${sans};letter-spacing:2px;color:#D4DCEC;">by DPA Help Center</div>`:''}
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="44" style="margin:9px 0 11px;"><tr><td height="3" bgcolor="${red}" style="font-size:0;line-height:0;">&nbsp;</td></tr></table>
    <h1 style="margin:0;color:#FFFFFF;font:700 26px/1.18 ${serif};">${esc(title)}</h1>
  </td></tr>
  <tr><td style="padding:18px;color:${ink};font:15px/1.55 ${sans};">
    ${content}
    <table ${table} style="border-top:1px solid ${line};margin:12px 0 0;"><tr>
      <td width="47" style="padding-top:12px;"><div style="background:${navy};width:38px;border-radius:38px;color:white;text-align:center;font:700 9px/38px Georgia,serif;">DPA</div></td>
      <td style="padding-top:12px;"><strong style="color:${navy};">${esc(business)}</strong><br><span style="font-size:12px;color:${muted};">PREPHUB · first-time homebuyer preparation</span></td></tr></table>
  </td></tr></table>
  <div style="max-width:600px;padding:12px 2px;color:${muted};font:10px/1.5 ${sans};text-align:center;">
    ${esc(business)} · NMLS #${esc(publisher.nmls||'1577487')} · Equal Housing Opportunity<br>${esc(publisher.address)}
    <br><a style="color:${muted};" href="${esc(safe(publisher.unsubscribeUrl))}">Unsubscribe</a> ·
    <a style="color:${muted};" href="https://www.dpahelpcenter.com/privacy/">Privacy</a> ·
    <a style="color:${muted};" href="https://www.dpahelpcenter.com/sms-terms/">SMS terms</a>
  </div></td></tr></table></body></html>`;
  const plainPlans=plans.map(a=>paid[a.kind].slice(0,3).join(' · ')+'\n'+a.label+': '+a.url);
  const text=[title,copy.body.replace(/\*\*/g,''),...plainPlans,
    ...links.filter(a=>!plans.includes(a)).map(a=>a.label+': '+a.url),
    'Unsubscribe: '+publisher.unsubscribeUrl].filter(Boolean).join('\n\n');
  return {subject:copy.subject,html,text};
}
