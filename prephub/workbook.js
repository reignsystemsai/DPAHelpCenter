(function(){
'use strict';
const root=document.getElementById('homebuyer-credit-staging'),q=s=>root.querySelector(s),all=s=>Array.from(root.querySelectorAll(s));
const url='https://fklchtsxahepzfzgcqdp.supabase.co',key='sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk',sessionKey='prephub-workbook-session-v1';
const emailReturn=location.hash.includes('access_token=')||new URLSearchParams(location.search).has('code');
const accountClient=window.supabase.createClient(url,key,{auth:{storageKey:'dpa-prephub-auth-v2'}});
window.PrepHubAccount=accountClient;
let accountReady=Promise.resolve(),incomeUI=null,employmentUI=null;
let saveTimer=null,saveInFlight=null,lastSave=null,editRevision=0,retryCount=0,autoReady=false,authSettled=false;
class DirtyFields extends Set{add(key){super.add(key);editRevision++;retryCount=0;persistDraft();scheduleAutoSave();return this;}}
const emptyState=()=>({debts:[],debt_notes:'',flags:[],flag_notes:'',questions:[],own_questions:'',checklist:[],pathway_tasks:{},action_checks:{},credit_review:null,review_feedback:'',review_chats:{},review_income:'',review_debt:'',analysis:'',report_notes:'',pathway_step:'reports',dispute_bureau:'Experian',dispute_item:'',dispute_reason:'',dispute_evidence:'',dispute_confirm:false,dispute_draft:'',dispute_requests:[],disputes_sent:'',followup_baseline:[],followup_notes:'',progress_scores:[],progress_start:null,progress_anchor:'',progress_excluded:[],progress_history:[],department_checks:{},credit_inputs:{},household_income:null,employment_history:null});
let session=null,profile=null,pending=null,active='reports',dirty=new DirtyFields(),reports=[],state=emptyState();
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);
const notice=t=>{q('#prep-global-status').textContent=t;q('#wb-save-status').textContent=t;const status=q('#wb-letter-status');if(status)status.textContent=t;};
const redact=t=>t.replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g,'[identifier removed]').replace(/\b\d{10,19}\b/g,'[account number removed]');
async function request(action,data={},auth=true,expectedOwner=null){if(auth){await accountReady;const current=await accountClient.auth.getSession();session=current.data?.session||null;if(current.error||!session){signIn();throw new Error('Reconnect your PREPHUB account to save. Your edits are still here.');}if(session.expires_at*1000<Date.now()+60000){const renewed=await accountClient.auth.refreshSession();if(renewed.error||!renewed.data?.session)throw new Error('Your PREPHUB session has ended. Return to My PREPHUB to reconnect before saving; your edits are still here.');session=renewed.data.session;}}
if(expectedOwner&&session?.user?.id!==expectedOwner)throw new Error('Account changed. Reload your saved preparation before saving.');
const r=await fetch(url+'/functions/v1/'+(auth?'prephub-credit-workbook':'prephub-workbook-auth'),{method:'POST',headers:{apikey:key,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+session.access_token}:{})},body:JSON.stringify({action,lead_id:new URLSearchParams(location.search).get('lead')||localStorage.getItem('dpa_prephub_lead_id')||undefined,...data})});const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||d.message||'This could not be completed.');return d;}
function setSaveStatus(text){if(/^(?:Saved|Saving|Changes waiting|New changes waiting|Autosave connected|Recovered changes)/i.test(text))text='';incomeUI?.status(text);employmentUI?.status(text);const status=q('#prep-autosave-status');if(status)status.textContent=text;all('[data-prep-save-status]').forEach(el=>el.textContent=text);}
function syncSessionControls(){if(!authSettled){['#wb-login','#wb-signout','#prep-account-login','#prep-account-logout'].forEach(id=>q(id).hidden=true);setSaveStatus('Loading your account…');return;}const connected=!!session;q('#wb-login').hidden=connected;q('#wb-signout').hidden=!connected;q('#prep-account-login').hidden=connected;q('#prep-account-logout').hidden=!connected;if(!connected){autoReady=false;clearTimeout(saveTimer);setSaveStatus('Sign in to save your preparation');}else setSaveStatus('Autosave connected');}
function scheduleAutoSave(delay=750){if(!session||!autoReady||!dirty.size)return;clearTimeout(saveTimer);setSaveStatus('Changes waiting to save…');saveTimer=setTimeout(()=>save().catch(error=>{persistDraft();setSaveStatus('Not saved · Your changes are kept on this browser');notice(error.message);if(retryCount++<3&&navigator.onLine!==false){clearTimeout(saveTimer);saveTimer=setTimeout(()=>scheduleAutoSave(0),Math.min(30000,1000*2**retryCount));}}),delay);}

const draftPrefix='dpa-prephub-work-draft-v2:';
function draftKey(owner){return draftPrefix+owner;}
function persistDraft(){
 const owner=session?.user?.id;if(!owner||!dirty.size)return;
 try{const content=snapshot(),fields=Object.fromEntries([...dirty].map(k=>[k,k==='employment_history'?content.household_income?.employment_history:content[k]]));localStorage.setItem(draftKey(owner),JSON.stringify({owner,version:2,updated_at:Date.now(),fields}));}catch(error){console.warn('PREPHUB draft could not be retained on this browser.');}
}
function restoreDraft(owner){
 try{const draft=JSON.parse(localStorage.getItem(draftKey(owner))||'null');if(!draft||draft.owner!==owner||draft.version!==2||Date.now()-draft.updated_at>30*86400000)return;for(const [key,value] of Object.entries(draft.fields||{})){if(Object.hasOwn(state,key)&&!dirty.has(key)){state[key]=value;Set.prototype.add.call(dirty,key);editRevision++;}}}catch{}
}
function clearDraft(owner){if(owner)try{localStorage.removeItem(draftKey(owner));}catch{}}
function flushPending(){persistDraft();if(session&&autoReady&&dirty.size)return save().catch(error=>{setSaveStatus('Not saved · Your changes are kept on this browser');notice(error.message);});return Promise.resolve();}
window.addEventListener('pagehide',()=>{persistDraft();flushPending();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushPending();else if(session&&autoReady&&dirty.size)scheduleAutoSave(0);});
window.addEventListener('online',()=>{retryCount=0;if(session&&autoReady&&dirty.size)scheduleAutoSave(0);});

function signIn(){if(window.PrepHubSignIn)window.PrepHubSignIn();}
async function authenticated(fn){await accountReady;return fn();}
function workbookId(){if(typeof crypto.randomUUID==='function')return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,n=>n.toString(16).padStart(2,'0'));return h.slice(0,4).join('')+'-'+h.slice(4,6).join('')+'-'+h.slice(6,8).join('')+'-'+h.slice(8,10).join('')+'-'+h.slice(10).join('');}
function renderProfileRequest(r){all('[data-plan]').forEach(b=>{const requested=!!r&&r.plan_key===b.dataset.plan;b.dataset.requested=String(requested);b.disabled=requested;b.textContent=requested?'Requested':'I Want to Start This Plan';});}
async function load(){const owner=session?.user?.id;const data=await request('load',{},true,owner);if(owner!==session?.user?.id)return;profile=data.profile;reports=data.reports||[];const server={...(data.workbook?.content||{})};server.employment_history=server.household_income?.employment_history||null;for(const k of Object.keys(state))if(!dirty.has(k)&&server[k]!==undefined)state[k]=server[k];restoreDraft(owner);q('#wb-account-label').textContent=(profile.first_name||'Your')+'’s PREPHUB credit preparation';q('#wb-account-status').textContent='Signed in · Save preparation changes to your profile. Report files are private.';syncSessionControls();renderProfileRequest(profile.credit_plan_request);if(state.credit_review)captureReportScores(state.credit_review);renderAll();renderPathway();renderSavedReports();autoReady=true;setSaveStatus(dirty.size?'Recovered changes waiting to save…':'Saved');persistDraft();scheduleAutoSave();window.PrepHubWorkbookLoaded=true;window.dispatchEvent(new Event('prephub-workbook-loaded'));}
q('#wb-login').addEventListener('click',()=>{if(!session)signIn();else q('#wb-account-status').textContent='Your PREPHUB profile is connected.';});
q('#wb-signout').addEventListener('click',()=>window.PrepHubSignOut?.());
all('[data-wb-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
q('#wb-email-form').addEventListener('submit',async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;q('#wb-login-status').textContent='Sending your code…';try{const d=await request('send_login',{email:q('#wb-email').value},false);q('#wb-login-status').textContent=d.message;q('#wb-code-form').hidden=false;q('#wb-code').focus();}catch(err){q('#wb-login-status').textContent=err.message;}finally{button.disabled=false;}});
q('#wb-code-form').addEventListener('submit',async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;q('#wb-login-status').textContent='Opening your preparation…';try{const d=await request('verify_login',{email:q('#wb-email').value,code:q('#wb-code').value},false);const connected=await accountClient.auth.setSession({access_token:d.session.access_token,refresh_token:d.session.refresh_token});if(connected.error)throw connected.error;session=connected.data.session;await load();q('#wb-login-dialog').close();const next=pending;pending=null;if(next)await next();}catch(err){q('#wb-login-status').textContent=err.message;}finally{button.disabled=false;}});
const titles={reports:'Gather My Three Credit Reports',flags:'Analyze My Reports for Discrepancies',disputes:'Start My Disputes',followup:'Track Your Progress',balances:'My Balances & Monthly Payments',questions:'My Homebuyer Questions'};
all('[data-wb-panel]').forEach(panel=>{const host=q('#wb-content-'+panel.dataset.wbPanel);if(host){host.append(panel);panel.hidden=false;}});
function open(panel){const button=q('[data-workbook="'+panel+'"]'),host=q('#wb-content-'+panel);const expanded=button.getAttribute('aria-expanded')!=='true';all('[data-workbook]').forEach(b=>{b.setAttribute('aria-expanded','false');q('#wb-content-'+b.dataset.workbook).hidden=true;});active=panel;if(['reports','flags','disputes','followup'].includes(panel)){state.pathway_step=panel;dirty.add('pathway_step');}q('#wb-title').textContent=titles[panel];if(expanded){button.setAttribute('aria-expanded','true');host.hidden=false;host.append(q('#wb-save-status'));notice('');}}
all('[data-workbook]').forEach(b=>b.addEventListener('click',()=>open(b.dataset.workbook)));
const categories=[['credit_card','Credit card'],['installment','Installment loan'],['student','Student loan'],['alimony','Alimony'],['child_support','Child support']];
function addDebt(value={}){if(state.debts.length>=30){notice('You can list up to 30 accounts or obligations.');return;}state.debts.push({id:workbookId(),type:'credit_card',name:'',balance:'',payment:'',...value});dirty.add('debts');renderDebts();}
function renderDebts(){const container=q('#wb-debt-rows');container.replaceChildren();state.debts.forEach((debt,index)=>{const div=document.createElement('div');div.className='wb-debt-row';const fields=document.createElement('div');fields.className='wb-debt-fields';function field(labelText,k,type){const label=document.createElement('label');label.textContent=labelText;const input=type==='select'?document.createElement('select'):document.createElement('input');if(type==='select'){categories.forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;input.append(o);});}else{input.type=type;if(type==='number'){input.min='0';input.max='1000000';input.step='any';input.inputMode='decimal';}else input.maxLength=80;}input.value=debt[k];input.addEventListener('input',()=>{debt[k]=input.value;dirty.add('debts');totals();});label.append(input);fields.append(label);}field('Account or obligation','type','select');field('Nickname / company','name','text');field('Current balance ($)','balance','number');field('Required monthly payment ($)','payment','number');const remove=document.createElement('button');remove.type='button';remove.className='textbtn';remove.textContent='Remove this entry';remove.addEventListener('click',()=>{state.debts.splice(index,1);dirty.add('debts');renderDebts();});div.append(fields,remove);container.append(div);});totals();}
function totals(){let balances=0,credit=0,support=0;state.debts.forEach(d=>{const b=Number(d.balance)||0,p=Number(d.payment)||0;if(b>=0)balances+=b;if(p>=0){if(['alimony','child_support'].includes(d.type))support+=p;else credit+=p;}});q('#wb-total-balances').textContent=money(balances);q('#wb-total-credit').textContent=money(credit);q('#wb-total-support').textContent=money(support);}
q('#wb-add-debt').addEventListener('click',()=>addDebt());
const flags=[['charge_off','Charge-off details need review','Compare ownership, balance, status, and reporting dates with your records.'],['bankruptcy','Bankruptcy information needs review','Compare the reported dates and status with the court records.'],['lien','Lien or public-record information needs review','Check the source, ownership, dates, and whether the information belongs in this report.'],['identity','Names, addresses, or accounts I don’t recognize','Compare personal details and account ownership with your records.'],['balance','Balances or credit limits that look incorrect','Compare with recent statements and reporting dates.'],['payment','Payments incorrectly shown late or unpaid','Check dates, payment confirmations, and account statements.'],['duplicate','The same debt appears more than once','Check creditor names and whether entries describe the same obligation.'],['closed','Closed or paid accounts show an unexpected status','Check payoff letters, closure records, and the last update.'],['collection','Collection details need verification','Check the creditor, amount, ownership, and supporting records.'],['inquiry','An inquiry I don’t recognize','Compare with credit applications you authorized.'],['age','Dates or the age of an item need review','Ask a qualified specialist to check reporting dates and applicable limits.'],['student','Student loan balance, status, or payment needs review','Compare servicer statements and your repayment arrangement.']];
const questions=[['priorities','What should I work on first in my credit preparation?'],['score','Which mortgage score and DPA target should I confirm with a lender?'],['student','How will my student loan payment be treated for the mortgage?'],['cards','How should I balance card payments with saving for my first home?'],['errors','Which report items need supporting records or a specialist review?'],['budget','Do my monthly obligations fit the housing payment I’m considering?']];
function checks(container,list,keyName){const c=q(container);c.replaceChildren();list.forEach(([id,title,copy])=>{const div=document.createElement('div');div.className='wb-flag';const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=state[keyName].includes(id);input.addEventListener('change',()=>{state[keyName]=input.checked?[...new Set([...state[keyName],id])]:state[keyName].filter(k=>k!==id);dirty.add(keyName);callPrompt();});label.append(input,document.createTextNode(title));div.append(label);if(copy){const small=document.createElement('small');small.textContent=copy;div.append(small);}c.append(div);});}
[['#wb-debt-notes','debt_notes'],['#wb-own-questions','own_questions']].forEach(([id,k])=>q(id).addEventListener('input',()=>{state[k]=q(id).value;dirty.add(k);callPrompt();}));
function callPrompt(){const selected=questions.filter(([id])=>state.questions.includes(id)).map(([,t])=>t);q('#wb-call-prompt').textContent='“I’m preparing to buy my first home. Please review my saved credit preparation. '+(selected.length?selected.join(' '):'What should I work on first?')+(state.own_questions?' My own questions: '+state.own_questions:'')+'”';}
function renderDepartmentChecks(){const counters={};all('[data-check]').filter(e=>e.dataset.check!=='credit').forEach(e=>{const area=e.dataset.check,key=area+'-'+(counters[area]=(counters[area]||0)+1);e.checked=!!state.department_checks[key];e.dispatchEvent(new Event('change',{bubbles:true}));});}
function renderAll(){window.dispatchEvent(new Event('prephub-credit-workbook-saved'));renderCreditInputs();incomeUI?.restore(state.household_income);employmentUI?.restore(state.employment_history,!dirty.has('employment_history'));renderDepartmentChecks();renderDebts();checks('#wb-question-list',questions,'questions');q('#wb-debt-notes').value=state.debt_notes;q('#wb-own-questions').value=state.own_questions;callPrompt();renderPathway();renderSavedReports();}
function snapshot(){const debts=state.debts.map(d=>({id:d.id,type:d.type,name:redact(d.name).slice(0,80),balance:d.balance===''?null:(Number.isFinite(Number(d.balance))?Number(d.balance):String(d.balance).slice(0,80)),payment:d.payment===''?null:(Number.isFinite(Number(d.payment))?Number(d.payment):String(d.payment).slice(0,80))}));const {employment_history,...content}=state;return {...content,household_income:{...(state.household_income||{}),employment_history},review_chats:reviewChatSnapshot(),dispute_requests:(state.dispute_requests||[]).map(r=>({...r,reason:redact(r.reason).slice(0,2000)})),debts,debt_notes:redact(state.debt_notes),flag_notes:redact(state.flag_notes),own_questions:redact(state.own_questions),checklist:[(q('[data-task="reports"]')?.checked??!!state.checklist[0]),(q('[data-support-check="balances"]')?.checked??!!state.checklist[1]),(q('[data-task="flags"]')?.checked??!!state.checklist[2]),(q('[data-support-check="questions"]')?.checked??!!state.checklist[3])],pathway_tasks:{...state.pathway_tasks,...Object.fromEntries(all('[data-task]').map(e=>[e.dataset.task,e.checked]))}};}
function confirmDisputeNotesSaved(content){
 all('[data-dispute-save-key]').forEach(status=>{const key=status.getAttribute('data-dispute-save-key'),sent=(content.dispute_requests||[]).find(r=>r.key===key),current=(state.dispute_requests||[]).find(r=>r.key===key);if(sent&&current&&sent.reason===redact(current.reason).slice(0,2000)&&sent.bureau===current.bureau&&sent.selected===current.selected){status.textContent='Saved';const button=status.closest('.wb-dispute-note').querySelector('.wb-dispute-save-button');if(button)button.textContent='Saved';}});
}
async function save(){if(!autoReady)throw new Error('Your saved preparation has not loaded yet. Refresh to reconnect; your edits are kept on this browser.');clearTimeout(saveTimer);if(saveInFlight){await saveInFlight;if(!dirty.size)return lastSave;}let succeeded=false;saveInFlight=(async()=>{const revision=editRevision,owner=session?.user?.id,content=snapshot();notice('');setSaveStatus('');const data=await request('save',{content},true,owner);if(owner!==session?.user?.id)throw new Error('Account changed. Reload your saved preparation.');if(editRevision===revision){dirty.clear();clearDraft(owner);}else persistDraft();retryCount=0;lastSave=data;succeeded=true;confirmDisputeNotesSaved(content);const time=new Date(data.updated_at).toLocaleTimeString();notice('');setSaveStatus('');return data;})();try{return await saveInFlight;}finally{saveInFlight=null;if(succeeded&&dirty.size)scheduleAutoSave();}}

const creditInputIds=['wb-progress-score','wb-progress-date','wb-progress-bureau','wb-progress-model'];
function renderCreditInputs(){for(const id of creditInputIds){const el=q('#'+id);if(el&&state.credit_inputs[id]!==undefined)el.value=state.credit_inputs[id];}}
function captureCreditInputs(){state.credit_inputs={...state.credit_inputs,...Object.fromEntries(creditInputIds.map(id=>[id,q('#'+id)?.value||'']))};dirty.add('credit_inputs');}
creditInputIds.forEach(id=>{const el=q('#'+id);el?.addEventListener('input',captureCreditInputs);el?.addEventListener('change',captureCreditInputs);});

const departmentCounters={};all('[data-check]').filter(e=>e.dataset.check!=='credit').forEach(e=>{const area=e.dataset.check,k=area+'-'+(departmentCounters[area]=(departmentCounters[area]||0)+1);e.addEventListener('change',()=>{if(!!state.department_checks[k]!==e.checked){state.department_checks[k]=e.checked;dirty.add('department_checks');}});});
all('[data-wb-save]').forEach(b=>b.addEventListener('click',async()=>{b.disabled=true;try{await authenticated(save);}catch(err){notice(err.message);}finally{b.disabled=false;}}));
q('#wb-request-call').addEventListener('click',async()=>{if(!q('#wb-call-consent').checked){notice('Please confirm you want a callback about your saved preparation work.');return;}try{await authenticated(async()=>{await save();await request('call',{consent:true,questions:q('#wb-call-prompt').textContent});notice('Your callback request and saved preparation context have been recorded for specialist follow-up.');});}catch(err){notice(err.message);}});
['experian','equifax','transunion'].forEach(bureau=>{const div=document.createElement('section');div.className='wb-bureau';const title=document.createElement('h3');title.textContent=bureau[0].toUpperCase()+bureau.slice(1);const input=document.createElement('input');input.type='file';input.accept='application/pdf,image/png,image/jpeg';input.setAttribute('aria-label','Upload my '+title.textContent+' credit report');const status=document.createElement('p');status.className='cp-small';status.setAttribute('role','status');const saveButton=document.createElement('button');saveButton.type='button';saveButton.className='action';saveButton.textContent='Upload & Save '+title.textContent+' Report';const saved=document.createElement('p');saved.id='wb-saved-'+bureau;saved.className='cp-small';const uploadLabel=document.createElement('label');uploadLabel.textContent='Choose My '+title.textContent+' Credit Report';uploadLabel.append(input);div.append(title,uploadLabel,saveButton,status,saved);q('#wb-bureaus').append(div);
input.addEventListener('change',()=>{status.textContent=input.files[0]?'Report selected. Upload and save it to your profile.':'';});
saveButton.addEventListener('click',async()=>{const file=input.files[0];if(!validFile(file)){status.textContent='Choose a PDF, PNG, or JPG up to 10 MB.';return;}saveButton.disabled=true;try{await authenticated(async()=>{const result=await uploadCreditReport(file,bureau,text=>status.textContent=text);status.textContent=result.duplicate?'This report is already saved. No duplicate was added.':'Report saved privately. Use Analyze My Reports when you are ready.';input.value='';});}catch(err){status.textContent=err.message;}finally{saveButton.disabled=false;}});
});
async function reportFileDigest(file){const bytes=await file.arrayBuffer();const hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');}
async function uploadCreditReport(file,bureau,progress){
 await load();progress('Checking for an already saved copy…');const digest=await reportFileDigest(file);const ext=file.type==='application/pdf'?'pdf':file.type==='image/png'?'png':'jpg';const path=session.user.id+'/'+bureau+'-'+digest+'.'+ext;
 const previous=reports.filter(r=>r.bureau===bureau);if(previous.some(r=>r.storage_path===path))return {duplicate:true};
 for(const report of previous){const downloaded=await accountClient.storage.from('prephub-credit-reports').download(report.storage_path);if(downloaded.error||!downloaded.data)throw new Error('Could not check your saved reports for duplicates. Please try again; no new copy was added.');if(await reportFileDigest(downloaded.data)===digest)return {duplicate:true};}
 progress('Uploading your private report…');const uploaded=await fetch(url+'/storage/v1/object/prephub-credit-reports/'+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':file.type},body:file});
 if(!uploaded.ok){const result=await uploaded.json().catch(()=>({}));if(uploaded.status!==409&&result.statusCode!=='409'&&result.error!=='Duplicate')throw new Error('Upload failed. Please try again.');await load();if(reports.some(r=>r.storage_path===path))return {duplicate:true};}
 await request('report',{bureau,storage_path:path,extracted_text:'',reviewed_by_customer:false});await load();return {duplicate:false};
}
function validFile(f){return !!f&&f.size>0&&f.size<=10485760&&['application/pdf','image/png','image/jpeg'].includes(f.type);}
async function extract(file,progress){let worker=null,pdf=null;async function ocr(image){if(!worker)worker=await Tesseract.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0',langPath:'https://tessdata.projectnaptha.com/4.0.0',logger:m=>{if(m.status==='recognizing text')progress('Reading report text… '+Math.round(m.progress*100)+'%');}});const {data}=await worker.recognize(image);return data.text;}
try{if(file.type!=='application/pdf')return await ocr(file);progress('Opening PDF…');const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/pdf.worker.mjs';pdf=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;if(pdf.numPages>100)throw new Error('Split this report into files of 100 pages or fewer before reading.');let text='';for(let n=1;n<=pdf.numPages;n++){progress('Reading page '+n+' of '+pdf.numPages);const page=await pdf.getPage(n);const content=await page.getTextContent();let pageText=content.items.map(i=>i.str||'').join(' ');if(pageText.trim().length<40){const viewport=page.getViewport({scale:1.5}),canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;pageText=await ocr(canvas);}text+='\nPage '+n+'\n'+pageText;page.cleanup();}return text;}finally{if(worker)await worker.terminate();if(pdf)await pdf.destroy();}}
function renderSavedReports(){let total=0;['experian','equifax','transunion'].forEach(b=>{const count=reports.filter(r=>r.bureau===b).length;if(count)total++;const latest=reports.find(r=>r.bureau===b);q('#wb-saved-'+b).textContent=latest?'Current report saved · Uploaded '+new Date(latest.created_at).toLocaleDateString()+'.'+(count>1?' '+(count-1)+' earlier upload'+(count===2?'':'s')+' kept in your history. Analysis uses the latest report.':''):'No report saved for this bureau yet.';});const input=q('[data-check="credit"]');const completed=total===3;state.checklist[0]=completed;state.pathway_tasks.reports=completed;if(input&&input.checked!==completed){input.checked=completed;input.dispatchEvent(new Event('change',{bubbles:true}));}if(q('[data-report-completion]'))q('[data-report-completion]').textContent=completed?'Task complete':total+'/3 reports saved';renderFollowup();}
window.PrepHubSectionSave={readWorkbook:()=>state,writeReadinessSnapshot(value){if(!profile||!window.PrepHubReadinessBaseline)return;const previous=state.credit_inputs?.prepHubReadiness;if(previous&&JSON.stringify(previous.sections)===JSON.stringify(value.sections)&&JSON.stringify(previous.assessed)===JSON.stringify(value.assessed))return;state.credit_inputs={...state.credit_inputs,prepHubReadiness:{...value,recorded_at:new Date().toISOString()}};dirty.add('credit_inputs');},readReadiness:()=>state.credit_inputs?.prepReadiness||{},writeReadiness(value){state.credit_inputs={...state.credit_inputs,prepReadiness:value};dirty.add('credit_inputs');},readTaxes:()=>state.credit_inputs?.taxPreparation||{},writeTaxes(value){state.credit_inputs={...state.credit_inputs,taxPreparation:value};dirty.add('credit_inputs');},readFile:()=>state.credit_inputs?.fileChecks||{},writeFile(value){state.credit_inputs={...state.credit_inputs,fileChecks:value};dirty.add('credit_inputs');},readTours:()=>state.credit_inputs?.toursSeen||{},writeTours(value){state.credit_inputs={...state.credit_inputs,toursSeen:value};dirty.add('credit_inputs');},readSavings:()=>state.credit_inputs?.savingsFees||null,writeSavings(value){state.credit_inputs={...state.credit_inputs,savingsFees:value};dirty.add('credit_inputs');}};
window.PrepHubWorkbook={savePreparation:()=>authenticated(save),reload:load,flush:flushPending,requestPlan:async(planKey)=>authenticated(async()=>{const d=await request('plan',{plan_key:planKey});if(!d.saved||!d.request)throw new Error('Your request could not be saved. Please try again.');if(profile)profile.credit_plan_request=d.request;renderProfileRequest(d.request);return d;})};

const pathwayFields={'wb-dispute-bureau':'dispute_bureau','wb-dispute-item':'dispute_item','wb-dispute-reason':'dispute_reason','wb-dispute-evidence':'dispute_evidence','wb-dispute-draft':'dispute_draft'};
function renderPathway(){all('[data-wb-action]').forEach(e=>e.checked=!!state.action_checks[e.dataset.wbAction]);for(const [id,key] of Object.entries(pathwayFields))q('#'+id).value=state[key]||'';q('#wb-dispute-confirm').checked=state.dispute_confirm;all('[data-task]').forEach(e=>{const saved=state.pathway_tasks[e.dataset.task];if(saved!==undefined)e.checked=!!saved;else if(e.dataset.task==='flags')e.checked=!!state.checklist[2];});if(q('[data-support-check="balances"]'))q('[data-support-check="balances"]').checked=!!state.checklist[1];if(q('[data-support-check="questions"]'))q('[data-support-check="questions"]').checked=!!state.checklist[3];renderFollowup();renderCreditReview();renderDisputeFindings();}
function localDate(value=new Date()){const d=value instanceof Date?value:new Date(value);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function checkpointDate(anchor,days){const d=new Date(anchor+'T12:00:00');d.setDate(d.getDate()+days);return localDate(d);}
function progressEvents(){const excluded=new Set(state.progress_excluded||[]);return [...(state.progress_scores||[]).map(s=>({...s,kind:'score'})),...reports.filter(r=>!excluded.has(r.id)).map(r=>({id:r.id,date:localDate(r.created_at),bureau:r.bureau,kind:'report'}))].filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e.date)).sort((a,b)=>a.date.localeCompare(b.date));}
function startingReportScores(){
 const existing=state.progress_start;
 const scores=(state.progress_scores||[]).filter(s=>s.source==='report'&&Number.isInteger(s.score)&&s.score>=300&&s.score<=850&&!state.progress_excluded.includes(s.report_id)).sort((a,b)=>a.date.localeCompare(b.date));
 if(!scores.length)return existing||null;
 const first=new Map();for(const score of scores)if(!first.has(score.bureau))first.set(score.bureau,{...score});
 const baseline=existing?.scores?.length?existing.scores.map(s=>({...s})):[];for(const score of first.values()){const old=baseline.find(s=>s.bureau===score.bureau);if(!old)baseline.push(score);else if(old.id===score.id)Object.assign(old,score);}const next={date:existing?.date||state.progress_anchor||scores[0].date,scores:baseline};if(JSON.stringify(next)!==JSON.stringify(existing)){state.progress_start=next;dirty.add('progress_start');}return state.progress_start;
}
function renderFollowup(){const start=startingReportScores(),events=progressEvents(),anchor=state.progress_anchor||start?.date||events[0]?.date||localDate(),today=localDate();const summary=q('#wb-progress-summary');summary.replaceChildren(reviewNode('strong','Your starting point: '+new Date(anchor+'T12:00:00').toLocaleDateString()),reviewNode('p',events.length?'Your saved scores and report upload dates appear below.':'Add your starting score or upload your first report. Your timeline will begin from your first entry.'));for(const [bureau,label] of [['experian','EX · Experian'],['equifax','EQ · Equifax'],['transunion','TU · TransUnion']]){const score=start?.scores.find(s=>s.bureau===bureau);summary.append(reviewNode('p',score?label+': '+score.score+' · '+(score.model||'Model not specified')+(score.score_date?' · Report score date: '+score.score_date:''):label+(reports.some(r=>r.bureau===bureau)?': Score not found in readable report text. Double-check your report or ask AI to scan again.':': Please upload documents for this bureau.'),'wb-progress-event'));}summary.append(reviewNode('p',start?'These scores were extracted from your starting reports. Later scores appear in your progress timeline.':'Analyze a report that includes a readable credit score to record your starting scores.','cp-small'));if(['experian','equifax','transunion'].some(b=>!reports.some(r=>r.bureau===b))){const upload=reviewNode('button','Upload Missing Bureau Documents','action secondary');upload.type='button';upload.addEventListener('click',()=>{if(q('[data-workbook="reports"]').getAttribute('aria-expanded')!=='true')open('reports');q('[data-workbook="reports"]').scrollIntoView({behavior:'smooth',block:'start'});});summary.append(upload);}appendAnalysisRecheck(summary);const timeline=q('#wb-progress-timeline');timeline.replaceChildren();for(let month=0;month<=12;month++){const marker=checkpointDate(anchor,month*30),previous=month?checkpointDate(anchor,(month-1)*30):null;const card=document.createElement('li');card.className='wb-progress-marker'+(marker===today?' current':marker<today?' past':'');card.append(reviewNode('strong',month?'Month '+month+' · Day '+month*30:'Starting Point'),reviewNode('time',new Date(marker+'T12:00:00').toLocaleDateString()));const entries=events.filter(e=>month?e.date>previous&&e.date<=marker:e.date<=marker);entries.forEach(e=>{const row=reviewNode('p',(e.kind==='score'?e.score+' · '+(e.model||'Model not specified'):'Report uploaded')+' · '+e.bureau+' · '+new Date(e.date+'T12:00:00').toLocaleDateString(),'wb-progress-event');card.append(row);});if(!entries.length)card.append(reviewNode('p',marker<=today?'Add a score or an updated report for this check-in.':'Your next 30-day progress checkpoint.','cp-small'));timeline.append(card);}q('#wb-progress-date').value=q('#wb-progress-date').value||today;const done=events.some(e=>e.date>=checkpointDate(anchor,330))&&today>=checkpointDate(anchor,360);if(q('[data-task="followup"]'))q('[data-task="followup"]').checked=done;state.pathway_tasks.followup=done;if(q('[data-followup-completion]'))q('[data-followup-completion]').textContent=done?'12 months tracked':'12-month tracker';const checks=all('[data-task]');if(q('[data-count="credit"]'))q('[data-count="credit"]').textContent=checks.filter(e=>e.checked).length+' of 4 complete';}
async function saveProgress(message){renderFollowup();await accountReady;if(session){try{await save();q('#wb-progress-status').textContent=message+' Saved to your PREPHUB profile.';}catch(e){q('#wb-progress-status').textContent=e.message;}}else q('#wb-progress-status').textContent=message+' Not saved yet. Connect your PREPHUB profile to save this timeline.';}
q('#wb-add-progress-score').addEventListener('click',async()=>{const score=Number(q('#wb-progress-score').value),date=q('#wb-progress-date').value;if(!Number.isInteger(score)||score<300||score>850||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>localDate()){q('#wb-progress-status').textContent='Enter a score from 300 to 850 and a valid score date up to today.';return;}if(state.progress_scores.length>=120){q('#wb-progress-status').textContent='Start a fresh timeline to add more score entries.';return;}state.progress_scores.push({id:workbookId(),score,date,bureau:q('#wb-progress-bureau').value,model:q('#wb-progress-model').value.trim().slice(0,60),source:'manual'});dirty.add('progress_scores');q('#wb-progress-score').value='';captureCreditInputs();await saveProgress('Score added.');});
q('#wb-progress-fresh').addEventListener('click',async()=>{state.progress_history=[{scores:state.progress_scores,anchor:state.progress_anchor,excluded:state.progress_excluded,starting_point:state.progress_start,archived_at:new Date().toISOString()},...(state.progress_history||[])].slice(0,3);state.progress_scores=[];state.progress_start=null;state.progress_anchor=localDate();state.progress_excluded=reports.map(r=>r.id);['progress_history','progress_scores','progress_start','progress_anchor','progress_excluded'].forEach(k=>dirty.add(k));await saveProgress('Fresh timeline started. Your report files remain saved and the previous timeline is archived.');});
function captureReportScores(review){if(!Array.isArray(review.report_scores))return;for(const s of review.report_scores){if(!Number.isInteger(s.score)||s.score<300||s.score>850)continue;const report=reports.find(r=>r.bureau===s.bureau);if(!report||state.progress_excluded.includes(report.id))continue;const id='report-score-'+report.id+'-'+s.score_model;const value={id,score:s.score,date:localDate(report.created_at),bureau:s.bureau,model:s.score_model||'Report model not specified',source:'report',report_id:report.id,score_date:s.score_date};const prior=state.progress_scores.find(v=>v.id===id);if(prior){if(JSON.stringify(prior)===JSON.stringify(value))continue;Object.assign(prior,value);}else state.progress_scores.push(value);dirty.add('progress_scores');}renderFollowup();}
for(const [id,key] of Object.entries(pathwayFields))q('#'+id).addEventListener('input',()=>{state[key]=q('#'+id).value;dirty.add(key);if(key==='disputes_sent'){state.followup_baseline=reports.map(r=>r.id);dirty.add('followup_baseline');renderFollowup();}});
q('#wb-dispute-confirm').addEventListener('change',()=>{state.dispute_confirm=q('#wb-dispute-confirm').checked;dirty.add('dispute_confirm');});
all('[data-task]').forEach(e=>e.addEventListener('change',()=>{state.pathway_tasks[e.dataset.task]=e.checked;dirty.add('pathway_tasks');}));
all('[data-support-check]').forEach(e=>e.addEventListener('change',()=>{state.checklist[e.dataset.supportCheck==='balances'?1:3]=e.checked;dirty.add('checklist');}));
q('#wb-upload-updated').addEventListener('click',()=>{open('reports');q('[data-workbook="reports"]').scrollIntoView({behavior:'smooth',block:'start'});notice('Upload an updated report from whichever bureau you have. Your earlier reports remain saved. Choose free analysis to read any reported score.');});
async function scanUploadedReports(){await load();const latest=[];for(const bureau of ['experian','equifax','transunion']){const report=reports.find(r=>r.bureau===bureau);if(report)latest.push(report);}if(!latest.length)throw new Error('Upload at least one report before requesting analysis.');let readable=0;const failures=[];for(let i=0;i<latest.length;i++){const report=latest[i];notice('Scanning '+report.bureau[0].toUpperCase()+report.bureau.slice(1)+' · '+(i+1)+' of '+latest.length+' uploaded reports…');try{const downloaded=await accountClient.storage.from('prephub-credit-reports').download(report.storage_path);if(downloaded.error||!downloaded.data)throw new Error('Could not open this report.');const blob=downloaded.data;const file=new File([blob],report.storage_path.split('/').pop(),{type:blob.type});const text=redact(await extract(file,t=>notice(t))).slice(0,60000);await request('report',{bureau:report.bureau,storage_path:report.storage_path,extracted_text:text,reviewed_by_customer:false});if(text.trim())readable++;else failures.push(report.bureau);}catch{failures.push(report.bureau);}}if(!readable)throw new Error('The uploaded files could not be read. Try a clearer report or choose a plan for specialist review.');await load();if(failures.length)notice('Some report pages could not be read. Your review will explain the missing information.');}
async function pathwayAi(kind){if(!aiConfigured){notice('PREPHUB is not connected yet.');return;}const button=q(kind==='analysis'?'#wb-ai-analysis':'#wb-ai-dispute');if(kind==='analysis'&&!reports.length){notice('Upload at least one report, then choose Analyze My Reports.');return;}if(kind==='dispute'&&(!state.dispute_confirm||!state.dispute_bureau||!state.dispute_item.trim()||!state.dispute_reason.trim())){notice('Describe a specific discrepancy and confirm you reviewed it before drafting a letter.');return;}button.disabled=true;button.setAttribute('aria-busy','true');try{await authenticated(async()=>{await save();if(kind==='analysis')await scanUploadedReports();notice(kind==='analysis'?'PREPHUB is preparing your itemized review…':'PREPHUB is preparing your dispute letter draft…');const question=kind==='analysis'?'Analyze the available report text from whichever bureaus I have uploaded. Do not require all three. Provide an itemized numbered review. For each item include: bureau and account nickname, reported issue and evidence, whether it is a possible discrepancy or a credit concern requiring a non-dispute action, affected scoring factor, how it may affect my credit profile, priority with reasoning, documents to verify, and my next action. Distinguish accurate negative information from possible errors. Do not invent score-point ranges. In the score-change field say Estimate unavailable without a validated score-specific simulator. Explain whether correcting a confirmed error might help, have no effect, or have uncertain effects. Do not add impacts together. Note missing bureaus and uncertain OCR readings. End with the top three priorities.':('Draft a concise factual consumer dispute letter to '+state.dispute_bureau+' about this item: '+state.dispute_item+'. My stated discrepancy and requested correction: '+state.dispute_reason+'. Supporting records: '+state.dispute_evidence+'. Use my stated facts only; use placeholders for missing name, address, dates, report reference, and recipient address. Do not invent claims or identifiers. Request investigation and correction if appropriate. Do not claim I sent this letter.').slice(0,2000);const d=kind==='analysis'?await request('analyze',{review_feedback:redact(state.review_feedback||'').slice(0,2000)}):await request('ask',{question});const field=kind==='analysis'?'analysis':'dispute_draft';if(kind==='analysis'){state.credit_review=d.review;captureReportScores(d.review);dirty.add('credit_review');renderCreditReview();renderDisputeFindings();}state[field]=kind==='analysis'?d.review.summary:d.answer;if(kind==='dispute')q('#wb-dispute-draft').value=state[field];dirty.add(field);await save();notice('Prepared and saved. Double-check each finding against your original report.');});return true;}catch(err){notice(err.message);return false;}finally{button.disabled=!aiConfigured;button.setAttribute('aria-busy','false');}}
all('[data-wb-action]').forEach(e=>e.addEventListener('change',()=>{state.action_checks[e.dataset.wbAction]=e.checked;dirty.add('action_checks');}));
all('[data-wb-next]').forEach(button=>button.addEventListener('click',async()=>{const next=button.dataset.wbNext,previous=state.pathway_step;button.disabled=true;try{await accountReady;state.pathway_step=next;dirty.add('pathway_step');if(session)await save();const target=q('[data-workbook="'+next+'"]');if(target.getAttribute('aria-expanded')!=='true')open(next);target.scrollIntoView({behavior:'smooth',block:'start'});target.focus();if(!session)notice('Connect your PREPHUB account to save your notes and current step.');}catch(err){state.pathway_step=previous;notice(err.message);}finally{button.disabled=false;}}));

const reviewCategories={collection:'Collections',charge_off:'Charge-offs',medical_collection:'Medical collections',bankruptcy:'Bankruptcies',delinquent_student_loan:'Possible student-loan delinquency · Verify',late_payment:'Late-payment accounts'};
function reviewNode(tag,text,cls){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el;}
const reviewChatBusy=new Set(),reviewChatViews=new Set();
function reviewChatFor(key,title=''){
 if(!state.review_chats||typeof state.review_chats!=='object'||Array.isArray(state.review_chats))state.review_chats={};
 if(!state.review_chats[key])state.review_chats[key]={title,note:'',messages:[],confirmed_note:'',updated_at:new Date().toISOString()};
 return state.review_chats[key];
}
function reviewChatSnapshot(){
 let remaining=24000;const entries=Object.entries(state.review_chats||{}).filter(([,thread])=>thread.note||(thread.messages||[]).length).sort((a,b)=>(b[1].updated_at||'').localeCompare(a[1].updated_at||'')).slice(0,8);
 return Object.fromEntries(entries.map(([key,thread])=>{const messages=[];for(const message of (thread.messages||[]).slice(-8).reverse()){const text=redact(String(message.text||'')).slice(0,2400);if(text.length>remaining)break;remaining-=text.length;messages.unshift({role:message.role==='assistant'?'assistant':'user',text,created_at:message.created_at});}return [key,{title:redact(thread.title||'').slice(0,100),note:redact(thread.note||'').slice(0,2000),confirmed_note:redact(thread.confirmed_note||'').slice(0,2000),messages,updated_at:thread.updated_at}];}));
}
function refreshReviewChatViews(){for(const view of reviewChatViews){if(!root.contains(view.block)){reviewChatViews.delete(view);continue;}view.render();}}
function addReviewChatMessage(thread,role,text){thread.messages.push({role,text:redact(text).slice(0,2400),created_at:new Date().toISOString()});thread.messages=thread.messages.slice(-8);thread.updated_at=new Date().toISOString();dirty.add('review_chats');refreshReviewChatViews();}
async function scanConcernReports(progress){
 const data=await request('load');reports=data.reports||[];const latest=['experian','equifax','transunion'].map(b=>reports.find(r=>r.bureau===b)).filter(Boolean);
 if(!latest.length)throw new Error('Upload a report before asking AI to check it.');const ids=[],failed=[];
 for(const report of latest){progress('Reading '+(report.bureau==='transunion'?'TransUnion':report.bureau[0].toUpperCase()+report.bureau.slice(1))+' for your concern…');try{const downloaded=await accountClient.storage.from('prephub-credit-reports').download(report.storage_path);if(downloaded.error||!downloaded.data)throw new Error('Could not open report');const blob=downloaded.data,file=new File([blob],report.storage_path.split('/').pop(),{type:blob.type}),text=redact(await extract(file,progress)).slice(0,60000);if(!text.trim())throw new Error('Unreadable report');await request('report',{bureau:report.bureau,storage_path:report.storage_path,extracted_text:text,reviewed_by_customer:false});ids.push(report.id);}catch{failed.push(report.bureau);}}
 if(!ids.length)throw new Error('The reports could not be read. Your note is saved; upload a clearer report or try again.');return {ids,failed};
}
async function runReviewChat(key,title,mode,progress){
 if(reviewChatBusy.has(key))return;const thread=reviewChatFor(key,title),note=thread.note.trim();if(!note){progress('Describe which detail you want checked first.');return;}
 reviewChatBusy.add(key);refreshReviewChatViews();let accountId=session?.user?.id;
 try{await authenticated(async()=>{
  addReviewChatMessage(thread,'user','Please check my uploaded report again concerning: '+note);progress('Checking your report for this concern…');
  const scanned=await scanConcernReports(progress);if(accountId&&session?.user?.id!==accountId)throw new Error('Your account changed. This check was stopped.');accountId=session?.user?.id;
  const response=await request('review_concern',{mode:'verify',concern:redact(note).slice(0,2000),item_title:redact(title).slice(0,100),messages:thread.messages.slice(-6),scanned_report_ids:scanned.ids,unreadable_bureaus:scanned.failed});
  if(accountId&&session?.user?.id!==accountId)throw new Error('Your account changed. This reply was not added.');
  let answer=response.reply;if(response.evidence?.length)answer+='\n\nReport evidence:\n'+response.evidence.map(e=>e.bureau+': “'+e.excerpt+'”').join('\n');
  addReviewChatMessage(thread,'assistant',answer);progress('Check completed. Your reply is above.');
 });}catch(error){progress(error.message||'This check could not finish. Your note is still here. Please try again.');}finally{reviewChatBusy.delete(key);refreshReviewChatViews();}
}
function appendAnalysisRecheck(host,itemTitle=''){
 const key='concern:'+JSON.stringify(itemTitle||'report-review'),thread=reviewChatFor(key,itemTitle);const block=reviewNode('div','','wb-analysis-recheck');const toggle=reviewNode('button',itemTitle?'Please Double-Check This':'Something Seems Wrong?','action secondary');toggle.type='button';toggle.setAttribute('aria-expanded','false');
 const note=reviewNode('div','','wb-dispute-note wb-analysis-chat');note.hidden=true;const log=reviewNode('div','','wb-review-chat-log');log.setAttribute('role','log');log.setAttribute('aria-label','PREPHUB report review conversation');log.setAttribute('aria-live','polite');
 const intro=reviewNode('p','Describe what seems wrong. Check Again reviews your concern and uploaded report text using OpenAI. Save stores your notes and conversation without running another check.','cp-small');const label=reviewNode('label','What would you like PREPHUB to verify?');const input=document.createElement('textarea');input.rows=3;input.maxLength=2000;input.value=thread.note;input.placeholder='For example: You marked my student loan delinquent, but it is deferred and current. Please verify the payment status.';label.append(input);
 const status=reviewNode('p','','cp-small');status.setAttribute('role','status');const send=reviewNode('button','Check Again','action secondary');send.type='button';const refresh=reviewNode('button','Save','action');refresh.type='button';const close=reviewNode('button','Close','textbtn');close.type='button';
 let saving=false,savedVersion='';const version=()=>JSON.stringify([reviewChatFor(key,itemTitle).note,reviewChatFor(key,itemTitle).messages]);
 function render(){const current=reviewChatFor(key,itemTitle);log.replaceChildren();if(!current.messages.length)log.append(reviewNode('p','PREPHUB will reply here.','cp-small'));for(const message of current.messages){const bubble=reviewNode('div','','wb-review-chat-message '+message.role);bubble.append(reviewNode('strong',message.role==='assistant'?'PREPHUB':'You'),reviewNode('p',message.text));log.append(bubble);}log.scrollTop=log.scrollHeight;const busy=reviewChatBusy.has(key);send.disabled=busy||!current.note.trim();refresh.disabled=saving;refresh.textContent=saving?'Saving…':savedVersion===version()?'Saved':'Save';input.disabled=busy;send.setAttribute('aria-busy',String(busy));refresh.setAttribute('aria-busy',String(saving));if(input.value!==current.note)input.value=current.note;}
 reviewChatViews.add({block,key,render});input.addEventListener('input',()=>{const current=reviewChatFor(key,itemTitle);current.note=input.value.slice(0,2000);current.updated_at=new Date().toISOString();dirty.add('review_chats');status.textContent='Choose Check Again to review this concern, or Save to keep your notes.';refreshReviewChatViews();});
 send.addEventListener('click',()=>runReviewChat(key,itemTitle,'verify',text=>status.textContent=text));refresh.addEventListener('click',async()=>{if(saving)return;saving=true;const submitted=version();status.textContent='Saving…';render();try{await authenticated(()=>save());savedVersion=submitted;status.textContent=submitted===version()?'Saved':'Your earlier notes were saved. New changes are waiting to save.';}catch(error){status.textContent='Not saved. '+(error.message||'Your notes are still here. Please try again.');}finally{saving=false;render();}});close.addEventListener('click',()=>{note.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus();});const actions=reviewNode('div','','wb-dispute-note-actions');actions.append(send,refresh);note.append(intro,log,label,actions,status,close);
 toggle.addEventListener('click',()=>{note.hidden=!note.hidden;toggle.setAttribute('aria-expanded',String(!note.hidden));if(!note.hidden){render();input.focus();}});block.append(toggle,note);host.append(block);render();
}
function renderCreditReview(){window.dispatchEvent(new Event('prephub-credit-workbook-saved'));const host=q('#wb-credit-review'),review=state.credit_review;if(!review||!Array.isArray(review.items)){host.replaceChildren(reviewNode('p','Your findings will appear after analysis. No findings have been generated yet.','cp-small'));return;}host.replaceChildren();host.append(reviewNode('h3','Your Credit Findings · Please Verify'),reviewNode('p','AI may misread account status. Double-check that each finding is correct against your original report before acting.','cp-small'),reviewNode('p',review.summary));appendAnalysisRecheck(host);const counts=document.createElement('div');counts.className='wb-review-counts';for(const [category,label] of Object.entries(reviewCategories)){const count=review.items.filter(i=>Array.isArray(i.categories)&&i.categories.includes(category)).length;const tile=document.createElement('div');tile.append(reviewNode('strong',String(count)),reviewNode('span',label));counts.append(tile);}host.append(counts,reviewNode('p','Counts reflect findings in the readable uploaded reports. Categories can overlap; the same account across bureaus is counted once. Check each finding against the original report.','cp-small'));if(!review.items.length)host.append(reviewNode('p','No supported items in these categories were identified. This does not establish mortgage preparation.'));review.items.forEach(item=>{const card=document.createElement('article');card.className='wb-review-item';card.append(reviewNode('h4',item.title),reviewNode('p',(item.bureaus||[]).join(' · '),'cp-small'));[['The finding',item.evidence],['Why it matters',item.credit_impact],['Your next step',item.next_step],['Homebuyer support',item.homebuyer_support]].forEach(([label,text])=>{const line=document.createElement('p');line.append(reviewNode('strong',label+': '),document.createTextNode(text||''));card.append(line);});appendAnalysisRecheck(card,item.title);host.append(card);});host.append(reviewNode('p',review.limitations,'cp-small'));}
function disputeReviewBureaus(item){const bureaus=[...new Set((Array.isArray(item.bureaus)?item.bureaus:[]).filter(b=>['experian','equifax','transunion'].includes(b)))];return bureaus.length?bureaus:[null];}
function appendCreditorHelp(card,item){
 if(!(item.categories||[]).some(c=>['collection','charge_off','medical_collection'].includes(c)))return;
 const contact=item.creditor_contact||{};const details=document.createElement('details');details.append(reviewNode('summary','Contact the Creditor · Settlement & Pay-for-Delete'));
 details.append(reviewNode('h4','Contact details from your report'));
 const available=[['Creditor / collector',contact.name],['Phone',contact.phone],['Mailing address',contact.address]].filter(([,value])=>typeof value==='string'&&value.trim());
 if(available.length){available.forEach(([label,value])=>details.append(reviewNode('p',label+': '+value)));details.append(reviewNode('p','Report excerpt: '+(contact.source||'Check the original report.'),'cp-small'));}
 else details.append(reviewNode('p','Contact details were not available in this analysis. Check the creditor information section of your original report or your latest collection notice. Run a new analysis to extract available report contacts.'));
 details.append(reviewNode('p','Confirm the current debt owner and the contact using the original report and the company’s official website before sharing information or paying. An original creditor may have sold the debt.','cp-small'));
 [['What is a settlement?','An agreement to resolve a debt for an agreed amount, often less than the full balance. Ask whether that amount fully satisfies the debt and how the account will be reported. A settled account may remain on your credit report.'],['What is pay-for-delete?','A request for a collector to remove its reported collection account in exchange for an agreed payment. The collector may refuse; payment does not guarantee removal. Removing a collection does not automatically remove an original creditor’s charge-off.'],['How to negotiate','Verify the debt and balance first. Decide what you can afford without missing essential bills. Ask about a lump-sum settlement or affordable installments. Start with an offer within your budget; ask for a counteroffer rather than agreeing to more than you can pay. Get the settlement amount, deadline, satisfaction of the debt, and any reporting promises in writing before paying.'],['A simple script','After verifying the debt: “I can afford $___ as a lump sum, or $___ per month. What settlement options can you offer? Will that fully satisfy this debt? How will you report it? For a collection, do you offer removal of your entry after payment? Please send the terms in writing before I pay.”'],['Before paying an older debt','In some states, a payment or acknowledgment can restart the deadline for a collection lawsuit. Check the debt’s age and state rules before making a promise or payment. If a debt was discharged in bankruptcy, review it with an attorney before negotiating.']].forEach(([title,copy])=>details.append(reviewNode('h4',title),reviewNode('p',copy)));
 [['CFPB: Negotiating a settlement','https://www.consumerfinance.gov/ask-cfpb/how-do-i-negotiate-a-settlement-with-a-debt-collector-en-1447/'],['CFPB: Older debts','https://www.consumerfinance.gov/ask-cfpb/can-debt-collectors-collect-a-debt-thats-several-years-old-en-1423/'],['Experian: Accurate negative information','https://www.experian.com/blogs/ask-experian/can-remove-negative-accurate-information-credit-report/']].forEach(([label,url])=>{const link=reviewNode('a',label,'textbtn');link.href=url;link.target='_blank';link.rel='noopener noreferrer';details.append(link);});card.append(details);
}
function disputeFindingKey(item){return JSON.stringify([item.title||'',disputeReviewBureaus(item).filter(Boolean).sort()]);}
function disputeRequestFor(item){if(!Array.isArray(state.dispute_requests))state.dispute_requests=[];return state.dispute_requests.find(r=>r.key===disputeFindingKey(item));}
function renderDisputeFindings(){
 let host=q('#wb-dispute-findings');const wasOpen=!!host.querySelector('.wb-disputes-fold')?.open,review=state.credit_review;host.replaceChildren();
 if(!review||!Array.isArray(review.items)){host.append(reviewNode('p','Your potential letter count will appear after your free AI analysis.'));return;}
 const closeScreen=reviewNode('button','Close My Disputes','textbtn wb-disputes-close');closeScreen.type='button';closeScreen.addEventListener('click',()=>{q('#wb-content-disputes').hidden=true;const toggle=q('[data-workbook="disputes"]');toggle.setAttribute('aria-expanded','false');toggle.focus();});host.append(closeScreen);
 const letters=review.items.reduce((sum,item)=>sum+disputeReviewBureaus(item).length,0);
 const fold=document.createElement('details');fold.className='wb-disputes-fold wb-compact-fold';fold.open=wasOpen;const heading=reviewNode('summary',letters+' potential dispute letter'+(letters===1?'':'s')+' to review');const body=reviewNode('div','','wb-fold-body');fold.append(heading,body);host.append(fold);host=body;
 host.append(reviewNode('p','Select everything you want to dispute and provide a brief reason for each. Your selections and reasons save to your PREPHUB profile, so we have them when you pay for letter preparation.','cp-small'),reviewNode('p','Every negative or flagged finding is available for review. One potential draft per item and reporting bureau. These are review opportunities, not confirmed errors or guaranteed removals.','cp-small'));
 review.items.forEach((item,index)=>{
  const card=document.createElement('article');card.className='wb-review-item';
  card.append(reviewNode('h4',item.title),reviewNode('p',(item.categories||[]).map(c=>reviewCategories[c]||'Other concern').join(' · '),'cp-small'),reviewNode('strong',item.dispute_status==='possible_inaccuracy'?'Possible discrepancy to verify':item.dispute_status==='credit_concern'?'Negative item · Review for possible dispute':'Needs verification · Review for possible dispute'),reviewNode('p',item.dispute_reason||item.evidence),reviewNode('p',item.next_step));
  appendCreditorHelp(card,item);appendAnalysisRecheck(card,item.title);
  const saved=disputeRequestFor(item);const button=reviewNode('button',saved?.selected?'Selected for Dispute · Edit Notes':'I Would Like to Dispute This','action secondary wb-dispute-select');button.type='button';button.setAttribute('aria-pressed',String(!!saved?.selected));
  const note=document.createElement('div');note.className='wb-dispute-note';note.hidden=!saved?.selected;
  const label=reviewNode('label','Why would you like to dispute this?');const reason=document.createElement('textarea');reason.rows=3;reason.maxLength=2000;reason.value=saved?.reason||'';reason.placeholder='Briefly explain what may be wrong or incomplete.';reason.className='wb-dispute-reason';const guidance=reviewNode('span','Describe what the report says, why you believe it is wrong or incomplete, and what you want corrected. Include any facts or records that support your explanation.','cp-small wb-dispute-guidance');guidance.id='wb-dispute-guidance-'+index;reason.setAttribute('aria-label','Why would you like to dispute this?');reason.setAttribute('aria-describedby',guidance.id);guidance.style.cssText='display:block;color:#657086;font-weight:400;margin-top:6px';label.append(guidance,reason);
  const bureauLabel=reviewNode('label','Reporting bureau');const known=disputeReviewBureaus(item).filter(Boolean);const bureauSelect=document.createElement(known.length?'input':'select');bureauSelect.className='wb-dispute-bureau';
  if(!known.length){const placeholder=reviewNode('option','Choose the reporting bureau');placeholder.value='';bureauSelect.append(placeholder);['Experian','Equifax','TransUnion'].forEach(text=>{const option=reviewNode('option',text);option.value=text;bureauSelect.append(option);});}
  else {const text=known.map(b=>b==='transunion'?'TransUnion':b[0].toUpperCase()+b.slice(1)).join(', ');bureauSelect.type='text';bureauSelect.readOnly=true;bureauSelect.value=text;}
  if(saved?.bureau&&!known.length)bureauSelect.value=saved.bureau;bureauLabel.append(bureauSelect);
  function update(selected){let entry=disputeRequestFor(item);if(!entry){entry={key:disputeFindingKey(item),title:(item.title||'').slice(0,100),bureaus:known,selected:false,reason:'',bureau:''};state.dispute_requests.push(entry);}entry.selected=selected;entry.reason=reason.value.slice(0,2000);entry.bureau=bureauSelect.value;entry.updated_at=new Date().toISOString();dirty.add('dispute_requests');}
  const noteStatus=reviewNode('p','','cp-small');noteStatus.setAttribute('role','status');noteStatus.setAttribute('data-dispute-save-key',disputeFindingKey(item));
  button.addEventListener('click',()=>{update(true);note.hidden=false;button.textContent='Selected for Dispute · Edit Notes';button.setAttribute('aria-pressed','true');reason.focus();});
  function changed(){update(!!disputeRequestFor(item)?.selected);saveNotes.textContent='Save My Notes';noteStatus.textContent='Changes waiting to save…';}
  reason.addEventListener('input',changed);bureauSelect.addEventListener('change',changed);
  const actions=reviewNode('div','','wb-dispute-note-actions');
  const saveNotes=reviewNode('button','Save My Notes','action wb-dispute-save-button');saveNotes.type='button';
  saveNotes.addEventListener('click',async()=>{update(true);const submittedReason=reason.value,submittedBureau=bureauSelect.value;saveNotes.disabled=true;saveNotes.setAttribute('aria-busy','true');noteStatus.textContent='Saving your notes…';try{await authenticated(()=>save());noteStatus.textContent=reason.value===submittedReason&&bureauSelect.value===submittedBureau?'Saved':'Your earlier notes were saved. Save your latest changes.';if(noteStatus.textContent==='Saved')saveNotes.textContent='Saved';}catch(error){noteStatus.textContent='Not saved. '+(error.message||'Please try again. Your notes are still here.');}finally{saveNotes.disabled=false;saveNotes.setAttribute('aria-busy','false');}});
  const closeNotes=reviewNode('button','Close','action secondary');closeNotes.type='button';closeNotes.setAttribute('aria-label','Close dispute notes');closeNotes.addEventListener('click',()=>{note.hidden=true;button.focus();});
  const remove=reviewNode('button','Remove from My Disputes','textbtn');remove.type='button';remove.addEventListener('click',()=>{update(false);note.hidden=true;button.textContent='I Would Like to Dispute This';button.setAttribute('aria-pressed','false');button.focus();});
  actions.append(saveNotes,closeNotes);note.append(label,bureauLabel,actions,noteStatus,remove);card.append(button,note);host.append(card);
 });
 if(!review.items.length)return;
 const prepare=reviewNode('button','Prepare My Dispute','action');prepare.type='button';const status=reviewNode('p','','cp-small');status.setAttribute('role','status');
 prepare.addEventListener('click',async()=>{
  const selected=(state.dispute_requests||[]).filter(r=>r.selected);
  if(!selected.length){status.textContent='Select at least one item to dispute.';return;}
  if(selected.some(r=>!r.reason.trim()||!r.bureau)){status.textContent='Provide a brief reason and reporting bureau for every selected item.';return;}
  prepare.disabled=true;status.textContent='Saving your dispute preparation…';
  try{await authenticated(async()=>{
   const first=selected[0];state.dispute_bureau=first.bureau.split(', ')[0];state.dispute_item=first.title;state.dispute_reason=first.reason.trim();state.dispute_evidence='';state.dispute_confirm=false;state.dispute_draft='';
   ['dispute_bureau','dispute_item','dispute_reason','dispute_evidence','dispute_confirm','dispute_draft','dispute_requests'].forEach(k=>dirty.add(k));
   await save();for(const [id,key] of Object.entries(pathwayFields))q('#'+id).value=state[key]||'';q('#wb-dispute-confirm').checked=false;
   status.textContent='Your selected items and reasons are saved. Want help sending them? Book a free credit call.';q('#cp-plan-options')?.scrollIntoView({behavior:'smooth',block:'center'});
  });}catch(error){status.textContent=error.message||'Your selections could not be saved. Please try again.';}finally{prepare.disabled=false;}
 });host.append(prepare,status);
}
q('#wb-ai-dispute-review').addEventListener('click',async()=>{const b=q('#wb-ai-dispute-review');b.disabled=true;b.setAttribute('aria-busy','true');try{await pathwayAi('analysis');renderDisputeFindings();}finally{b.disabled=!aiConfigured;b.setAttribute('aria-busy','false');}});
all('[data-review-plans]').forEach(b=>b.addEventListener('click',()=>{q('#cp-plan-options').hidden=false;q('#cp-plan-options').scrollIntoView({behavior:'smooth',block:'start'});}));
all('[data-dispute-plan]').forEach(b=>b.addEventListener('click',()=>{q('#cp-plan-options').hidden=false;const card=q('[data-plan="'+b.dataset.disputePlan+'"]').closest('.cp-plan');card.scrollIntoView({behavior:'smooth',block:'center'});q('[data-plan="'+b.dataset.disputePlan+'"]').focus();}));

q('#wb-ai-analysis').addEventListener('click',()=>pathwayAi('analysis'));q('#wb-ai-dispute').addEventListener('click',()=>pathwayAi('dispute'));
let aiConfigured=false;
function setAiStatus(text){all('[data-pathway-ai-status]').forEach(e=>e.textContent=text);}
request('capabilities',{},false).then(d=>{aiConfigured=d.ai_configured===true;['#wb-ai-analysis','#wb-ai-dispute','#wb-ai-dispute-review'].forEach(id=>q(id).disabled=!aiConfigured);const status=aiConfigured?'PREPHUB connected · Scans your uploaded reports when you choose Analyze, then reviews the available text and workbook notes.':'PREPHUB is prepared, but its server API key is not configured yet. You can organize and save your workbook now.';setAiStatus(status);}).catch(()=>{['#wb-ai-analysis','#wb-ai-dispute','#wb-ai-dispute-review'].forEach(id=>q(id).disabled=true);setAiStatus('PREPHUB could not connect right now. Please try again.');});
const incomeStore={edit(data){state.household_income=data;dirty.add('household_income');},save(){incomeUI?.validate();return save();},owner(){return session?.user?.id||null;},extract};

function parsePayStub(text){
 const fields={},source=String(text).slice(0,120000).replace(/\r/g,'');
 const amount='([0-9]+(?:,[0-9]{3})*(?:\\.[0-9]{1,2})?)';
 function labelled(label){const rx=new RegExp('(?:^|[\\n\\s])(?:'+label+')\\s*[:=$]?\\s*\\$?'+amount+'(?=\\s|$)','gi');const matches=[...source.matchAll(rx)].map(m=>Number(m[1].replace(/,/g,'')));const values=[...new Set(matches)];return values.length===1&&values[0]>=0&&values[0]<=1000000?String(values[0]):'';}
 const rate=labelled('hourly (?:pay )?rate|rate per hour');if(rate)fields.rate=rate;
 const gross=labelled('(?:base|regular|salary) pay (?:this period|current period)|current (?:base|regular|salary) pay');if(gross)fields.gross=gross;
 const hours=labelled('(?:regular|average) (?:weekly hours|hours per week)|hours per week');if(hours&&Number(hours)<=168)fields.hours=hours;
 const frequencies=[['semimonthly',/\b(?:semi[ -]?monthly|twice (?:a|per) month)\b/i],['biweekly',/\b(?:bi[ -]?weekly|every (?:two|2) weeks)\b/i],['weekly',/(?<!bi[ -])\bpay frequency\s*[:=]?\s*weekly\b/i],['monthly',/\bpay frequency\s*[:=]?\s*monthly\b/i]];
 const choices=frequencies.filter(([,rx])=>rx.test(source));if(choices.length===1)fields.frequency=choices[0][0];
 const employer=source.match(/(?:^|\n)\s*employer(?: name)?\s*:\s*([^\n]{2,80})/i);if(employer)fields.employer=employer[1].trim();
 const count=Object.keys(fields).length;
 return {fields,message:count?'Pay details found. Confirm the pay frequency, base pay, and regular weekly hours below. Blank or unclear fields need your input; overtime and net pay are excluded.':'This pay stub could not be matched confidently. Enter the details below from your document. No income estimate was inferred.'};
}

// /dti/ loads this file without preparation.js, so the number is here too. test/income-floor.test.mjs keeps them equal.
const incomeFloor=window.PrepHubPreparation?.incomeFloor||70000;
incomeUI=(()=>{
  const root=document.getElementById('household-workstation');if(!root)return null;
  const q=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
  const personIds=['name','last-name','employer','start','frequency','rate','hours','gross','consistent','extra','business','business-start','taxyear','profit','taxready','plready','other-source','other'];
  const debtIds=['auto','cards','student','loans','support','debts'];
  const field=id=>q('#iw-'+id);
  const currencyIds=['rate','gross','extra','profit','other','housing'];
  const currencyRaw=v=>String(v??'').replace(/[$,\s]/g,'');
  const readFields=()=>Object.fromEntries(personIds.map(id=>[id,field(id).type==='checkbox'?field(id).checked:currencyIds.includes(id)?currencyRaw(field(id).value):field(id).value]));
  const defaults=readFields();
  const blankPerson=()=>({type:'w2',pay:'hourly',fields:{...defaults},sampleStub:false,uploadOpen:false,recalculated:false,self:null});
  let people=[blankPerson()],active=0,uploadGeneration=0;
  const money=v=>v.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
  const number=v=>{const n=Number(currencyRaw(v));return Number.isFinite(n)&&n>=0&&n<=1000000?n:0;};
  const value=id=>number(field(id).value);
  function formatCurrencyInput(el){
    const raw=currencyRaw(el.value),amount=Number(raw);
    if(raw!==''&&Number.isFinite(amount))el.value=money(amount);
  }
  currencyIds.forEach(id=>{const el=field(id);el.type='text';el.inputMode='decimal';el.dataset.iwCurrency='true';el.removeAttribute('min');el.removeAttribute('max');el.removeAttribute('step');});
  root.addEventListener('focusin',e=>{if(e.target.dataset.iwCurrency)e.target.select();});
  root.addEventListener('focusout',e=>{if(e.target.dataset.iwCurrency)formatCurrencyInput(e.target);});
  function formatCurrencyFields(){all('[data-iw-currency]').forEach(el=>{if(el!==document.activeElement)formatCurrencyInput(el);});}
  const debtConfig={"auto":{"title":"Cars / Leases","singular":"Car / Lease","count":"car payment"},"cards":{"title":"Credit Cards","singular":"Credit Card","count":"card"},"student":{"title":"Student Loans","singular":"Student Loan","count":"student loan"},"loans":{"title":"Installment Loans","singular":"Installment Loan","count":"installment loan"},"support":{"title":"Required Support","singular":"Support Payment","count":"support payment"},"debts":{"title":"Other Debts","singular":"Other Debt","count":"other debt"}};
  let debtItems=Object.fromEntries(debtIds.map(id=>[id,[]]));
  function syncDebtTotals(){
    for(const id of debtIds){
      const rows=debtItems[id],total=rows.reduce((sum,row)=>sum+number(row.payment),0);
      field(id).value=total.toFixed(2);
      const label=q('[data-iw-debt-caption="'+id+'"]');
      if(label)label.textContent=rows.length+' '+debtConfig[id].count+(rows.length===1?'':'s')+' · '+money(total)+'/mo';
    }
  }
  function renderDebtCategory(id){
    const host=q('[data-iw-debt-rows="'+id+'"]');host.replaceChildren();
    debtItems[id].forEach((row,index)=>{
      const group=document.createElement('div');group.className='iw-debt-row';
      const nameLabel=document.createElement('label');nameLabel.textContent=debtConfig[id].singular+' '+(index+1);
      const nameInput=document.createElement('input');nameInput.type='text';nameInput.maxLength=80;nameInput.value=row.name;nameInput.placeholder='Name (optional)';nameInput.dataset.iwDebtCategory=id;nameInput.dataset.iwDebtIndex=String(index);nameInput.dataset.iwDebtField='name';nameInput.setAttribute('aria-label',debtConfig[id].singular+' '+(index+1)+' name');nameLabel.append(nameInput);
      const payLabel=document.createElement('label');payLabel.textContent=id==='cards'?'Monthly minimum ($)':'Monthly payment ($)';
      const payInput=document.createElement('input');payInput.type='text';payInput.dataset.iwCurrency='true';payInput.min='0';payInput.max='1000000';payInput.step='0.01';payInput.inputMode='decimal';payInput.value=row.payment;payInput.placeholder='0.00';payInput.dataset.iwDebtCategory=id;payInput.dataset.iwDebtIndex=String(index);payInput.dataset.iwDebtField='payment';payInput.setAttribute('aria-label',debtConfig[id].singular+' '+(index+1)+' monthly payment');payLabel.append(payInput);
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.dataset.iwDebtRemove=id;remove.dataset.iwDebtIndex=String(index);remove.setAttribute('aria-label','Remove '+debtConfig[id].singular+' '+(index+1));
      formatCurrencyInput(payInput);group.append(nameLabel,payLabel,remove);host.append(group);
    });
    syncDebtTotals();
  }
  function restoreDebtItems(source){
    for(const id of debtIds){
      const saved=source?.debt_items?.[id];
      debtItems[id]=Array.isArray(saved)?saved.slice(0,50).map(row=>({name:typeof row?.name==='string'?row.name.slice(0,80):'',payment:typeof row?.payment==='string'||typeof row?.payment==='number'?String(row.payment):''})):number(source?.debts?.[id])>0?[{name:'Previously saved total',payment:String(source.debts[id])}]:[];
      renderDebtCategory(id);
    }
  }
  function debtEdit(e){
    const el=e.target,id=el.dataset.iwDebtCategory,key=el.dataset.iwDebtField;
    if(!id||!['name','payment'].includes(key))return false;
    const row=debtItems[id]?.[Number(el.dataset.iwDebtIndex)];if(!row)return true;
    row[key]=key==='payment'?currencyRaw(el.value):el.value;syncDebtTotals();capture();update();dirty();return true;
  }
  function debtClick(b){
    const id=b.dataset.iwDebtAdd||b.dataset.iwDebtRemove||b.dataset.iwDebtDone;
    if(!id)return false;
    const group=q('[data-iw-debt-group="'+id+'"]');
    if(b.dataset.iwDebtDone){group.open=false;group.querySelector('summary').focus();return true;}
    if(b.dataset.iwDebtAdd){if(debtItems[id].length>=50){q('#iw-save-status').textContent='You can add up to 50 payments per category.';return true;}debtItems[id].push({name:'',payment:''});renderDebtCategory(id);group.open=true;group.querySelectorAll('[data-iw-debt-field="name"]')[debtItems[id].length-1].focus();}
    else {debtItems[id].splice(Number(b.dataset.iwDebtIndex),1);renderDebtCategory(id);}
    capture();update();dirty();return true;
  }

  const capture=()=>{people[active].fields=readFields();};
  // The 1099 worksheet decides the yearly figure every other part of PREPHUB already reads.
  function keepProfit(s){const r=window.PrepHubSelfIncome.result(s);field('profit').value=r.monthly?(r.monthly*12).toFixed(2):'';people[active].fields.profit=currencyRaw(field('profit').value);return r;}
  const selfIncome=window.PrepHubSelfIncome.mount(q('#iw-self-host'),{extract:(file,progress)=>incomeStore.extract(file,progress),person:()=>({index:active,name:people[active].fields.name,lastName:people[active].fields['last-name']}),changed(s){people[active].self=s;keepProfit(s);capture();people[active].recalculated=false;update();dirty();}});
  function personIncome(person){
    const f=person.fields,n=id=>number(f[id]);
    if(person.type==='self')return n('profit')/12;
    if(person.type==='other')return n('other');
    if(person.pay==='hourly')return n('rate')*Math.min(168,n('hours'))*52/12;
    return n('gross')*({weekly:52/12,biweekly:26/12,semimonthly:2,monthly:1}[f.frequency]||0);
  }
  const name=(person,index)=>[person.fields.name,person.fields['last-name']].filter(Boolean).join(' ').trim()||(index===0?'Your Income':'Person 2');
  function renderPerson(){
    const p=people[active];
    personIds.forEach(id=>{const el=field(id);if(el.type==='checkbox')el.checked=!!p.fields[id];else el.value=p.fields[id];});
    all('[data-iw-type]').forEach(e=>e.setAttribute('aria-pressed',String(e.dataset.iwType===p.type)));
    all('[data-iw-path]').forEach(e=>e.hidden=e.dataset.iwPath!==p.type);
    all('[data-iw-pay]').forEach(e=>e.setAttribute('aria-pressed',String(e.dataset.iwPay===p.pay)));
    all('[data-iw-hourly]').forEach(e=>e.hidden=p.pay!=='hourly');
    all('[data-iw-salary]').forEach(e=>e.hidden=p.pay!=='salary');
    q('#iw-remove-person').hidden=active!==1;
    if(p.type==='self'){p.self=selfIncome.show(p.self,p.fields.profit);keepProfit(p.self);}
    formatCurrencyFields();update();
  }
  function incomeComplete(){
 const numeric=['rate','hours','gross','extra','profit','other'];
 const validPeople=people.length>0&&people.every(p=>p.fields.name?.trim()&&p.fields['last-name']?.trim()&&personIncome(p)>0&&numeric.every(id=>{const raw=currencyRaw(p.fields[id]);if(raw==='')return true;const n=Number(raw);return Number.isFinite(n)&&n>=0&&n<=1000000&&(id!=='hours'||n<=168);}));
 const income=people.reduce((n,p)=>n+personIncome(p),0),housing=Number(currencyRaw(field('housing').value)),debt=debtIds.reduce((n,id)=>n+value(id),0);
 const validDebts=debtIds.every(id=>debtItems[id].every(row=>{const raw=currencyRaw(row.payment),n=Number(raw);return raw!==''&&Number.isFinite(n)&&n>=0&&n<=1000000;}));
 return !!(validPeople&&validDebts&&income*12>=incomeFloor&&q('#iw-debts-confirmed').checked&&Number.isFinite(housing)&&housing>0&&housing<=1000000&&debt+housing<income*57/100);
 }
  function update(){
    window.PrepHubPublishReadiness("income",incomeComplete(),people.some(p=>p.fields.name?.trim()||p.fields["last-name"]?.trim()||personIncome(p)>0)||currencyRaw(field("housing").value)!==""||q("#iw-debts-confirmed").checked);
    const p=people[active],individual=personIncome(p),income=people.reduce((sum,p)=>sum+personIncome(p),0);
    const debt=debtIds.reduce((sum,id)=>sum+value(id),0),housing=value('housing');
    const f=p.fields;
    q('#iw-upload-preview').hidden=!p.uploadOpen;
    q('#iw-upload-stub').setAttribute('aria-expanded',String(p.uploadOpen));
    q('#iw-upload-stub').textContent=p.sampleStub?'Replace Pay Stub':'Upload My Pay Stub';
    q('#iw-stub-review').hidden=!p.sampleStub;
    q('#iw-stub-review').textContent=p.stubMessage||'Review the pay details and confirm your regular weekly hours. Every field can be edited.';
    q('#iw-recalculate-status').textContent=p.recalculated?'Recalculated · Household total and DTI updated.':'Edit your details anytime. Estimates update as you type.';
    let formula='Enter your pay and hours to see the calculation.';
    if(p.type==='w2'&&individual){formula=p.pay==='hourly'?money(number(f.rate))+' × '+number(f.hours)+' hours × 52 weeks ÷ 12 months':money(number(f.gross))+' × '+({weekly:'52 checks ÷ 12 months',biweekly:'26 checks ÷ 12 months',semimonthly:'2 checks per month',monthly:'1 check per month'}[f.frequency]);}
    if(p.type==='self'){const r=p.self&&window.PrepHubSelfIncome.result(p.self);formula=individual?(r?.use==='bank'?'From your 12 months of bank statements.':'From your tax returns, with write-offs added back.')+' An estimate until your lender reviews it.':'Add your tax return numbers or 12 months of bank statements.';}
    if(p.type==='other')formula=individual?'Monthly amount entered. Eligibility and adjustments need lender review.':'Enter a monthly income amount.';
    q('#iw-variable').hidden=p.type!=='w2'||p.pay!=='hourly'||f.consistent==='fixed';
    q('#iw-income-label').textContent=name(p,active)+' · '+'estimated monthly income';
    q('#iw-income-result').textContent=individual?money(individual):'—';
    q('#iw-formula').textContent=formula;
    for(const id of ['side-income','review-income','household-total'])field(id).textContent=income?money(income):'—';
    q('#iw-side-label').textContent='Combined monthly income';
    const yearly=income*12,floor=incomeFloor,short=income>0&&yearly<floor;
    q('#iw-household-caption').textContent=(people.length===1?'1 person in this estimate':'2 people · Both income estimates combined')+(short?' · About '+money(yearly).replace(/\.\d+$/,'')+' a year. This step is done at $'+floor.toLocaleString('en-US')+'.'+(people.length===1?' If someone is buying with you, add their income.':' All steady income counts, including Social Security, disability and child support.'):'');
    for(const id of ['debt-result','side-debt','review-debts'])field(id).textContent=money(debt);
    q('#iw-side-housing').textContent=money(housing);q('#iw-side-total').textContent=money(debt+housing);q('#iw-side-dti').textContent=income?((debt+housing)/income*100).toFixed(1)+'%':'—';
    q('#iw-review-housing').textContent=money(housing);q('#iw-review-total').textContent=money(debt+housing);
    q('#iw-dti-label').textContent=housing?'Estimated household DTI with housing':'Estimated household DTI before housing';
    q('#iw-dti-result').textContent=income?((debt+housing)/income*100).toFixed(1)+'%':'—';
    q('#iw-dti-formula').textContent=income?'('+money(debt)+' debts + '+money(housing)+' housing) ÷ '+money(income)+' combined income × 100':'Add income to calculate your ratio.';
    const dti=income?(debt+housing)/income*100:null;
    const highDti=dti!==null&&dti>57;
    for(const id of ['iw-side-dti','iw-dti-result'])q('#'+id).classList.toggle('iw-dti-high',highDti);
    q('#iw-dti-warning').hidden=!highDti;
    q('#iw-dti-inline-warning').hidden=!highDti;
    const extras=people.reduce((sum,p)=>sum+(p.type==='w2'?number(p.fields.extra):0),0);
    q('#iw-side-extra').hidden=!extras;
    q('#iw-side-extra').textContent='Additional earnings entered: '+money(extras)+' / month. Not included in the base estimate.';
    all('[data-person]').forEach(e=>{const i=Number(e.dataset.person);e.hidden=i>=people.length;if(people[i])e.textContent=i===0?'Your Income':'+ Add Additional Person';e.setAttribute('aria-pressed',String(i===active));});
    q('#iw-add-person').hidden=people.length===2;
    const breakdown=q('#iw-person-breakdown');breakdown.replaceChildren();
    people.forEach((p,i)=>{const row=document.createElement('div');row.className='iw-person-line';const label=document.createElement('span');label.textContent=name(p,i);const amount=document.createElement('strong');amount.textContent=personIncome(p)?money(personIncome(p)):'—';row.append(label,amount);breakdown.append(row);});
  }
  function dirty(){incomeStore.edit(payload());all('[data-iw-save]').forEach(el=>el.textContent='Save My Numbers');q('#iw-save-status').textContent='Changes waiting to save';}
  function screen(step){capture();all('[data-iw-screen]').forEach(e=>e.hidden=e.dataset.iwScreen!==String(step));all('[data-iw-step]').forEach(e=>e.dataset.iwStep===String(step)?e.setAttribute('aria-current','step'):e.removeAttribute('aria-current'));update();}
  root.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return;if(debtClick(b))return;
    if(b.id==='iw-upload-stub'){q('#iw-stub-file').value='';q('#iw-stub-file').click();}
    else if(b.id==='iw-recalculate'){capture();people[active].recalculated=true;update();}
    else if(b.id==='iw-add-person'&&people.length===1){capture();people.push(blankPerson());active=1;renderPerson();dirty();field('name').focus();}
    else if(b.hasAttribute('data-person')){capture();active=Number(b.dataset.person);renderPerson();}
    else if(b.id==='iw-remove-person'){people.pop();active=0;renderPerson();dirty();}
    else if(b.dataset.iwType){capture();people[active].type=b.dataset.iwType;renderPerson();dirty();}
    else if(b.dataset.iwPay){capture();people[active].pay=b.dataset.iwPay;renderPerson();dirty();}
    else if(b.dataset.iwStep||b.dataset.iwNext)screen(b.dataset.iwStep||b.dataset.iwNext);
    else if(b.hasAttribute('data-iw-save')){capture();if(people.some(p=>!p.fields.name.trim()||!p.fields['last-name'].trim())){q('#iw-save-status').textContent='Enter first and last names for each person before saving.';return;}dirty();all('[data-iw-save]').forEach(el=>el.disabled=true);try{await incomeStore.save();}catch(error){q('#iw-save-status').textContent='Not saved · '+error.message;}finally{all('[data-iw-save]').forEach(el=>el.disabled=false);}}

  });
  root.addEventListener('input',e=>{if(e.target.id==='iw-stub-file')return;if(debtEdit(e))return;capture();people[active].recalculated=false;update();dirty();});
  root.addEventListener('change',e=>{if(e.target.id==='iw-stub-file')return;if(debtEdit(e))return;capture();people[active].recalculated=false;update();dirty();});
  function payload(){return {version:2,debt_items:Object.fromEntries(debtIds.map(id=>[id,debtItems[id].map(row=>({name:redact(row.name).slice(0,80),payment:row.payment}))])),people:people.map(p=>({type:p.type,pay:p.pay,fields:Object.fromEntries(Object.entries(p.fields).map(([k,v])=>[k,typeof v==='string'?redact(v).slice(0,300):v])),sampleStub:p.sampleStub,stubMessage:p.stubMessage||'',...(p.type==='self'&&p.self?{self:p.self,self_result:(r=>({tax:r.tax.ready?Math.round(r.tax.monthly):null,bank:r.bank.count?Math.round(r.bank.monthly):null,months:r.bank.count,use:r.use}))(window.PrepHubSelfIncome.result(p.self))}:{})})),debts:Object.fromEntries(debtIds.map(id=>[id,field(id).value])),housing:currencyRaw(field('housing').value),debtsConfirmed:q('#iw-debts-confirmed').checked,notes:redact(field('notes').value).slice(0,3000)};}
  function restore(data){uploadGeneration++;q('#iw-upload-stub').disabled=false;const source=data&&Array.isArray(data.people)?data:null;people=(source?source.people.slice(0,2):[blankPerson()]).map(p=>({...blankPerson(),type:['w2','self','other'].includes(p.type)?p.type:'w2',pay:p.pay==='salary'?'salary':'hourly',fields:{...defaults,...p.fields},self:p.self?window.PrepHubSelfIncome.clean(p.self):null,sampleStub:p.sampleStub===true,stubMessage:typeof p.stubMessage==='string'?p.stubMessage:''}));if(!people.length)people=[blankPerson()];active=Math.min(active,people.length-1);restoreDebtItems(source);q('#iw-debts-confirmed').checked=source?.debtsConfirmed===true;field('housing').value=source?.housing??'';field('notes').value=source?.notes??'';renderPerson();}
  q('#iw-stub-file').addEventListener('change',async()=>{
    const file=q('#iw-stub-file').files?.[0];if(!file)return;
    capture();const target=people[active],generation=++uploadGeneration,original=JSON.stringify(target.fields),owner=incomeStore.owner();
    const valid=['application/pdf','image/png','image/jpeg'].includes(file.type);
    target.uploadOpen=true;update();const status=q('#iw-upload-status');
    if(!valid||file.size>10*1024*1024){status.textContent='Choose a PDF, PNG, or JPG up to 10 MB.';return;}
    q('#iw-upload-stub').disabled=true;status.textContent='Reading your pay stub…';
    try{
      const text=await incomeStore.extract(file,t=>{if(generation===uploadGeneration)status.textContent=t.replace(/report/g,'pay stub');});
      if(generation!==uploadGeneration||owner!==incomeStore.owner()||!people.includes(target))return;
      if(JSON.stringify(target.fields)!==original)throw new Error('Your details changed while reading. Choose the file again to review it.');
      const found=parsePayStub(text);target.type='w2';target.sampleStub=true;target.uploadOpen=false;target.recalculated=false;
      // Replace old payroll amounts instead of silently mixing two different stubs.
      Object.assign(target.fields,{rate:'',gross:'',hours:'',frequency:'',consistent:'unsure',extra:''},found.fields);
      if(found.fields.rate)target.pay='hourly';else if(found.fields.gross)target.pay='salary';
      target.stubMessage=found.message;
      if(people[active]===target)renderPerson();else update();dirty();
    }catch(error){if(generation===uploadGeneration){target.uploadOpen=true;update();status.textContent=error.message||'Could not read this file. Try a clearer copy or enter your details below.';}}
    finally{q('#iw-upload-stub').disabled=false;}
  });
  renderPerson();
  return {restore,validate(){
 const numeric=['rate','hours','gross','extra','profit','other'];
 for(const p of people)for(const id of numeric){const v=p.fields[id];if(v===''||v===null||v===undefined)continue;const n=Number(currencyRaw(v));if(!Number.isFinite(n)||n>1000000||(id!=='profit'&&n<0)||(id==='hours'&&n>168)||n< -1000000)throw new Error('Check your income amounts and weekly hours before saving.');}
 for(const id of debtIds)for(const row of debtItems[id]){if(row.payment!==''&&(!Number.isFinite(Number(currencyRaw(row.payment)))||Number(currencyRaw(row.payment))<0||Number(currencyRaw(row.payment))>1000000))throw new Error('Enter valid non-negative monthly payments before saving.');}
 for(const id of [...debtIds,'housing']){const v=field(id).value;if(v!==''&&(!Number.isFinite(Number(currencyRaw(v)))||Number(currencyRaw(v))<0||Number(currencyRaw(v))>1000000))throw new Error('Enter valid non-negative monthly payments before saving.');}
 },status(text){q('#iw-save-status').textContent=text;if(/^Saved|All changes saved/.test(text))all('[data-iw-save]').forEach(el=>el.textContent='Save My Numbers');}};
})();


employmentUI=window.PrepHubEmploymentFactory?.({edit(data){state.employment_history=data;dirty.add('employment_history');},save(){employmentUI?.validate();return save();},owner(){return session?.user?.id||null;}});
renderAll();
accountClient.auth.onAuthStateChange((event,next)=>{const previousOwner=session?.user?.id,nextOwner=next?.user?.id;if(previousOwner!==nextOwner){if(event==='SIGNED_OUT')clearDraft(previousOwner);state=emptyState();dirty.clear();editRevision++;profile=null;reports=[];autoReady=false;clearTimeout(saveTimer);renderAll();}session=next;syncSessionControls();if(next&&(event==='SIGNED_IN'||event==='INITIAL_SESSION'))setTimeout(()=>load().catch(error=>{q('#wb-account-status').textContent=error.message;setSaveStatus('Could not load saved preparation');}),0);});
accountReady=(async()=>{
 const current=await accountClient.auth.getSession();
 if(current.error)throw current.error;
 const existing=current.data?.session||null;
 const intakeEmail=(localStorage.getItem('dpa_prephub_email')||'').trim().toLowerCase();
 const sameBuyer=!!intakeEmail&&existing?.user?.email?.toLowerCase()===intakeEmail;
 if(localStorage.getItem('dpa_prephub_require_email')&&!emailReturn&&existing&&!sameBuyer){
  const result=await accountClient.auth.signOut({scope:'local'});
  if(result.error)throw result.error;
  session=null;
 }else{
  session=existing;
 }
 if(emailReturn||sameBuyer)localStorage.removeItem('dpa_prephub_require_email');
 if(session){
  let oneTap=false;
  try{oneTap=sessionStorage.getItem("dpa-measurement-new-login")==="1";sessionStorage.removeItem("dpa-measurement-new-login");}catch{}
  if(emailReturn||oneTap)window.DpaGoogleTracking?.event("prephub_login");
 }
 syncSessionControls();
 if(session){
  const lead=new URLSearchParams(location.search).get('lead')||localStorage.getItem('dpa_prephub_lead_id');
  if(lead){
   const claimed=await accountClient.rpc('claim_prephub_lead',{p_lead_id:lead});
   if(claimed.error)throw claimed.error;
   localStorage.setItem('dpa_prephub_lead_id',lead);
  }
  if(session.user.email)localStorage.setItem('dpa_prephub_email',session.user.email);
 }
})();
window.PrepHubAccountReady=accountReady;
accountReady.then(()=>{authSettled=true;syncSessionControls();if(session)load().catch(err=>{q('#wb-account-status').textContent=err.message;});}).catch(async()=>{const current=await accountClient.auth.getSession();session=current.data?.session||null;if(!current.error){authSettled=true;syncSessionControls();}setSaveStatus('Account could not finish loading · Refresh to retry');});

// Keep the shared credit-request interface consistent on older department-page copies.
(function setupPlanRequestUI(){
 const legacy=!!q('[data-plan]')&&!q('[data-plan-note]');
 q('#cp-profile-request')?.remove();
 if(!legacy)return;
 const style=document.createElement('style');
 style.textContent="\n#homebuyer-credit-staging .cp-plan{position:relative}\n#homebuyer-credit-staging .cp-request-note{position:absolute;z-index:5;left:18px;right:18px;bottom:72px;padding:14px 36px 14px 14px;border:1px solid rgba(2,17,36,.14);border-radius:12px;background:rgba(255,255,255,.88);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:0 8px 28px rgba(2,17,36,.12);color:#021124;font-size:12px;line-height:1.45}\n#homebuyer-credit-staging .cp-request-note p{font-size:12px;min-height:0;margin:5px 0 0}\n#homebuyer-credit-staging .cp-request-note button{position:absolute;right:9px;top:7px;border:0;background:transparent;color:#021124;font-size:22px;line-height:1;cursor:pointer;padding:4px}\n#homebuyer-credit-staging [data-plan][data-requested=\"true\"]{opacity:1;background:#edf3f8;color:#021124;border-color:#cbd7e6;cursor:default}\n";
 root.append(style);
 q('.prep-brand .brand')?.remove();
 const logo=q('.prep-brand .logo');if(logo){logo.style.fontSize='32px';logo.style.lineHeight='1.1';logo.style.letterSpacing='-1px';}
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let textNode;while((textNode=walker.nextNode())){if(textNode.textContent.includes('PREPHUB AI'))textNode.textContent=textNode.textContent.replaceAll('PREPHUB AI','PREPHUB');if(textNode.textContent==='HOMEBUYER PATHWAY PREMIUM')textNode.textContent='HOMEBUYER PATHWAY PLUS';}
 all('[data-plan]').forEach(button=>{
  const note=document.createElement('div');note.className='cp-request-note';note.dataset.planNote=button.dataset.plan;note.hidden=true;
  note.innerHTML='<button type="button" aria-label="Close request message">×</button><strong>Request received</strong><p>Your plan request is saved. We’ll call you to discuss the next steps.</p>';
  note.querySelector('button').addEventListener('click',()=>{note.hidden=true;});button.after(note);
 });
 root.addEventListener('click',async event=>{
  const button=event.target.closest('[data-plan]');if(!button)return;
  event.preventDefault();event.stopImmediatePropagation();
  if(button.disabled||button.dataset.requested==='true')return;
  const note=q('[data-plan-note="'+button.dataset.plan+'"]');
  button.disabled=true;button.textContent='Requesting…';note.hidden=true;
  try{await window.PrepHubWorkbook.requestPlan(button.dataset.plan);note.querySelector('strong').textContent='Request received';note.querySelector('p').textContent='Your plan request is saved. We’ll call you to discuss the next steps.';}
  catch(error){note.querySelector('strong').textContent='Request not saved';note.querySelector('p').textContent=error.message||'Please try again.';}
  finally{if(button.dataset.requested!=='true'){button.disabled=false;button.textContent='I Want to Start This Plan';}note.hidden=false;}
 },true);
})();
})();
