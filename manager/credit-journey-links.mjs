const panels={
  'Start step 1':'reports','Upload my new reports':'reports','Upload my reports':'reports',
  'See my free credit analysis':'flags','See my analysis':'flags','My Free Homebuyer Credit Analysis':'flags',
  'Start my disputes':'disputes','Track your progress':'followup','Track my progress':'followup',
  'Choose my path':'plans','Pick my path':'plans','Choose my credit path':'plans','See plans':'plans','See our plans':'plans',
  'Want help instead? See plans':'plans','Watch + continue':'flags','Watch now':'followup',
  'Pick up my plan':'plans','Get my three reports':'reports','See what to fix first':'flags','Update my score':'followup',
};

export function creditActionSpec(button) {
  const label=button.label;
  const url=String(button.url||'');
  const action=url.match(/^\{\{credit_action:([a-z0-9-]+)\}\}$/)?.[1];
  if(action)return {kind:action,view:'credit'};
  if(url==='{{application_url}}')return {kind:'application'};
  if(url==='{{booking_url}}')return {kind:'booking'};
  if(url==='{{call_url}}')return {kind:'call'};
  if(url==='{{income_url}}')return {kind:'entry',view:'income'};
  if(url==='{{plan_url}}'||url==='{{credit_url}}'){
    const panel=panels[label]||panels[label.replace(/^Track Your Progress$/,'Track your progress')];
    return {kind:'entry',view:panel||url==='{{credit_url}}'?'credit':'overview',panel};
  }
  return {kind:'external',url};
}

export function isLiveCreditButton(value) {
  try {
    const url=new URL(value);
    return url.protocol==='https:'&&['www.dpahelpcenter.com','dpahelpcenter.com'].includes(url.hostname)
      &&!url.port&&!url.username&&!url.password&&!/test|preview|staging/i.test(url.pathname);
  } catch {
    return false;
  }
}
