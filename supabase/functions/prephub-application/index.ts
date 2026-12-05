import {renderDpaAccessEmail} from "../../../manager/dpa-email-brand.mjs";
import {dpaEmailPublisher} from "../_shared/dpa-email-publisher.ts";
import {personalSlugPattern} from "../../../manager/prephub-sms-redesign.mjs";
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { applicationKey, encryptApplication, decryptApplication } from './crypto.mjs';
import { exportMismo } from './mismo.mjs';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedOrigins = new Set(['https://dpahelpcenter.com', 'https://www.dpahelpcenter.com']);
const metadata = 'lead_id,user_id,revision,submitted_at,notification_sent_at,updated_at';
const uuid = (value: unknown) => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const clean = (value: unknown, limit = 150) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
function check(error: unknown) {
  if (error) throw new RequestError('The application request could not be completed.', 503);
}

function validatedDraft(value: any): any {
  let fields = 0;
  function normalize(input: any, depth = 0): any {
    if (depth > 6 || ++fields > 3500) throw new RequestError('Application data is too large.', 400);
    if (input == null || typeof input === 'boolean') return input;
    if (typeof input === 'number' && Number.isFinite(input)) return input;
    if (typeof input === 'string' && input.length <= 1500) return input.trim();
    if (Array.isArray(input) && input.length <= 24) return input.map(item => normalize(item, depth + 1));
    if (input && Object.getPrototypeOf(input) === Object.prototype) {
      return Object.fromEntries(Object.entries(input).map(([key, item]) => {
        if (!/^[a-zA-Z][a-zA-Z0-9]{0,59}$/.test(key) || ['constructor','prototype'].includes(key)) {
          throw new RequestError('Invalid application field.', 400);
        }
        return [key, normalize(item, depth + 1)];
      }));
    }
    throw new RequestError('Invalid application data.', 400);
  }
  const draft = normalize(value);
  if (!draft || !Array.isArray(draft.borrowers) || draft.borrowers.length < 1 || draft.borrowers.length > 2 ||
      draft.borrowers.some((person: any) => !person || typeof person !== 'object' || Array.isArray(person)) || !draft.loan) {
    throw new RequestError('Review borrower and loan information.', 400);
  }
  return draft;
}

async function audit(leadId: string, uid: string, event: string) {
  const { error } = await db.from('prephub_application_audit').insert({ lead_id: leadId, actor_id: uid, event });
  check(error);
}

async function notifyOwner(leadId: string, submittedAt: string) {
  const key = Deno.env.get('RESEND_API_KEY');
  const owner = Deno.env.get('PREPHUB_APPLICATION_NOTICE_EMAIL') || 'info@dpahelpcenter.com';
  if (!key || !owner || Date.now() - Date.parse(submittedAt) >= 23 * 3600000) return false;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(4500),
      headers: {
        Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
        'Idempotency-Key': 'prephub-application/' + leadId,
      },
      body: JSON.stringify({
        from: 'DPA Help Center PREPHUB <ready@mail.dpahelpcenter.com>', to: [owner],
        subject: 'PREPHUB application received',
        text: 'A new application is ready for authorized review. Sign in to the DPA Help Center Manager to review it.',
      }),
    });
    if (!response.ok) return false;
    const saved = await db.from('prephub_applications').update({notification_sent_at: new Date().toISOString()})
      .eq('lead_id', leadId).is('notification_sent_at', null);
    return !saved.error;
  } catch { return false; }
}

function maskedCopy(payload: any) {
  return {
    ...payload,
    borrowers: payload.borrowers.map((person: any) => ({
      ...person, ssn: '', ssnOnFile: !!person.ssn,
      ...(Array.isArray(person.assets) ? { assets: person.assets.map(({ account, ...row }: any) => ({ ...row, account: account ? 'Masked' : '' })) } : {}),
      ...(Array.isArray(person.liabilities) ? { liabilities: person.liabilities.map(({ account, ...row }: any) => ({ ...row, account: account ? 'Masked' : '' })) } : {}),
    })),
  };
}

const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function personalPathLead(slug: unknown) {
  if (typeof slug !== "string" || !personalSlugPattern.test(slug)) return null;
  const result = await db.rpc('prephub_resolve_sms_path',{p_slug:slug});
  check(result.error);
  return uuid(result.data) ? result.data : null;
}

async function ownedVideoLeads(user:any) {
  const columns='id,first_name,created_at,nurture_track,assessment';
  const [assigned,verified]=await Promise.all([
    db.from('prephub_leads').select(columns).eq('user_id',user.id).limit(30),
    user.email_confirmed_at&&user.email
      ? db.from('prephub_leads').select(columns).eq('email',user.email.trim().toLowerCase()).is('user_id',null).limit(30)
      : Promise.resolve({data:[],error:null}),
  ]);
  check(assigned.error); check(verified.error);
  const rows=[...(assigned.data||[]),...(verified.data||[])];
  if(!rows.length)return rows;
  const ops=await db.from('lead_operations').select('lead_id,archived_at,deleted_at').in('lead_id',rows.map(row=>row.id));
  check(ops.error);
  const removed=new Set((ops.data||[]).filter(row=>row.archived_at||row.deleted_at).map(row=>row.lead_id));
  return rows.filter(row=>!removed.has(row.id)&&['dpa','prephub'].includes(row.nurture_track));
}

async function sendApplicationLink(body: Record<string, unknown>, resume: boolean) {
  const email = clean(body.email,254).toLowerCase();
  if (!emailFormat.test(email)) throw new RequestError('Enter a valid email address.',400);
  const requestedPath = resume ? body.slug : null;
  if(requestedPath !== null && requestedPath !== undefined) {
    const leadId = await personalPathLead(requestedPath);
    if(!leadId)return;
    const match = await db.from('prephub_leads').select('id').eq('id',leadId).eq('email',email).maybeSingle();
    check(match.error);
    if(!match.data)return;
  }
  let details: Record<string,string> | null = null;
  if (!resume) {
    const firstName = clean(body.firstName,100);
    const lastName = clean(body.lastName,100);
    const phone = clean(body.phone,25).replace(/[^0-9]/g,'').replace(/^1(?=\d{10}$)/,'');
    const state = clean(body.state,2).toUpperCase();
    if (!firstName || !lastName || !/^[2-9]\d{2}[2-9]\d{6}$/.test(phone) || !['FL','GA'].includes(state)) {
      throw new RequestError('Enter your name, a valid phone number, and Florida or Georgia.',400);
    }
    details = {firstName,lastName,phone:'+1'+phone,state};
  }

  if (resume) {
    const existing = await db.from('prephub_leads').select('id').eq('email',email).limit(1).maybeSingle();
    check(existing.error);
    const pending = await db.from('prephub_application_starts').select('details').eq('email',email)
      .not('details','is',null).gte('created_at',new Date(Date.now()-86_400_000).toISOString())
      .order('created_at',{ascending:false}).limit(1).maybeSingle();
    check(pending.error);
    if (!existing.data && !pending.data) return;
    details = pending.data?.details || null;
  }

  const cutoff = new Date(Date.now()-60_000).toISOString();
  const recent = await db.from('prephub_application_starts').select('id').eq('email',email)
    .gte('created_at',cutoff).limit(1).maybeSingle();
  check(recent.error);
  if (recent.data) return;

  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new RequestError('Secure email is temporarily unavailable.',503);
  const pending = await db.from('prephub_application_starts').insert({email,details}).select('id').single();
  check(pending.error);
  try {
    const {data,error}=await db.auth.admin.generateLink({type:'magiclink',email});
    if (error || !data.properties?.hashed_token) throw Error('Could not generate an application link');
    const link = new URL('https://www.dpahelpcenter.com/application/');
    if (typeof requestedPath === 'string') link.pathname = '/' + requestedPath;
    if (resume && requestedPath == null && body.returnTo === 'video') link.pathname = '/video/';
    link.hash = new URLSearchParams({application_token:data.properties.hashed_token,request:pending.data.id}).toString();
    const publisher = await dpaEmailPublisher(db,email);
    const response = await fetch('https://api.resend.com/emails',{
      method:'POST',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json',
        'Idempotency-Key':'dpa-application-access/'+pending.data.id},
      body:JSON.stringify({
        from:'DPA Help Center <ready@mail.dpahelpcenter.com>',to:[email],
        subject:'Your secure DPA Help Center application link',
        html:renderDpaAccessEmail("application",{...publisher,accessUrl:link.href}),
        text:'Start or resume your DPA Help Center application: '+link.href+'\n\nIf you did not request a link, you can ignore this email.'
      })
    });
    if (!response.ok) throw Error('Could not send the application link');
  } catch {
    await db.from('prephub_application_starts').delete().eq('id',pending.data.id);
    throw new RequestError('We could not send your secure link. Please try again.',503);
  }
}

function revisionAndStep(body: any) {
  if (!Number.isSafeInteger(body.revision) || body.revision < 0) throw new RequestError('Invalid draft revision.',400);
  if (!Number.isInteger(body.step) || body.step < 0 || body.step > 11) throw new RequestError('Invalid application step.',400);
}
function preparePerson(person: any, previous: any, lender: string) {
  if (!lender) delete person.demographics;
  const ssn = lender ? (person.ssn ? String(person.ssn).replace(/[ -]/g,'') : previous?.ssn || '') : '';
  if (ssn && !/^\d{9}$/.test(ssn)) throw new RequestError('Enter a nine-digit Social Security number.',400);
  person.ssn = ssn;
  delete person.ssnOnFile;
  for (const kind of ['addresses','employment','otherIncome','properties','assets','liabilities']) {
    const rows = person[kind];
    if (rows !== undefined && (!Array.isArray(rows) || rows.some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry)))) {
      throw new RequestError('An application section contains invalid entries.',400);
    }
    if (['assets','liabilities'].includes(kind) && rows?.some((entry: any) => entry.account)) {
      throw new RequestError('Remove account numbers. They are not collected here.',400);
    }
  }
}
function readyPerson(person:any, lender: string) {
  return clean(person.firstName) && clean(person.lastName) && emailFormat.test(clean(person.email,320)) && (!lender || clean(person.ssn));
}
function recordedConsent(previous:any, version:string) {
  return previous?.consent?.version === version ? previous.consent : {version,acceptedAt:new Date().toISOString()};
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin',
    'Access-Control-Allow-Origin': allowedOrigins.has(origin) ? origin : 'https://www.dpahelpcenter.com',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
  if (origin && !allowedOrigins.has(origin)) return reply({error:'Origin not allowed.'},403);
  if (req.method === 'OPTIONS') return new Response(null, {status:204, headers});
  if (req.method !== 'POST') return reply({error:'Use POST.'},405);
  try {
    if (Deno.env.get('PREPHUB_APPLICATION_ENABLED') === 'false') {
      throw new RequestError('Online applications are temporarily unavailable.',503);
    }
    const configuredLender = Deno.env.get('PREPHUB_APPLICATION_LENDER_NAME');
    const configuredDisclosures = Deno.env.get('PREPHUB_APPLICATION_DISCLOSURES_URL');
    const lender = configuredLender && configuredDisclosures ? configuredLender : '';
    const noticeVersion = lender
      ? Deno.env.get('PREPHUB_APPLICATION_NOTICE_VERSION') || 'lender-2026-12-02'
      : 'dpa-intake-2026-12-02';
    const disclosuresUrl = new URL(lender ? configuredDisclosures! : 'https://www.dpahelpcenter.com/privacy/');
    if (disclosuresUrl.protocol !== 'https:' || disclosuresUrl.username || disclosuresUrl.password) {
      throw new RequestError('Application disclosures are unavailable.',503);
    }
    const raw = await req.text();
    if (raw.length > 160000) throw new RequestError('Application data is too large.', 413);
    let body: any;
    try {body = JSON.parse(raw);} catch {throw new RequestError('Invalid request.', 400);}
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError('Invalid request.',400);
    if (body.action === 'start_intake' || body.action === 'resume_link') {
      await sendApplicationLink(body,body.action === 'resume_link');
      return reply({ok:true});
    }
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new RequestError('Sign in to continue.', 401);
    const {data: auth, error: authError} = await db.auth.getUser(token);
    if (authError || !auth.user) throw new RequestError('Sign in again to continue.', 401);
    const uid = auth.user.id;
    if(body.action==='sms_video_options'||body.action==='sms_video_player'){
      const owned=await ownedVideoLeads(auth.user);
      if(body.action==='sms_video_options')return reply({leads:owned.map(lead=>({
        id:lead.id,firstName:lead.first_name,state:lead.assessment?.state||'',createdAt:lead.created_at
      }))});
      const record=owned.find(lead=>lead.id===body.leadId);
      if(!record)throw new RequestError('No video is available for that selection.',404);
      const cfg=await db.from('prephub_autopilot_settings').select('intro_webinar,dpa_webinar').eq('id',true).single();
      check(cfg.error);
      const webinar=cfg.data?.intro_webinar||cfg.data?.dpa_webinar;
      if(!uuid(webinar))throw new RequestError('The Getting Started video is unavailable.',503);
      const room=await db.rpc('prephub_autopilot_webinar_link',{p_webinar:webinar,p_lead:record.id});
      check(room.error);
      if(typeof room.data!=='string'||!room.data)throw new RequestError('The Getting Started video is unavailable.',503);
      const tracked=await db.rpc('prephub_record_sms_landing',{p_lead:record.id,p_event:'video_click'});
      check(tracked.error);
      const slot=webinar===cfg.data?.dpa_webinar?'dpa_webinar':'intro';
      const click=await db.from('prephub_autopilot_video_links').upsert({
        lead_id:record.id,slot,clicked_at:new Date().toISOString(),
        destination:'https://www.dpahelpcenter.com/webinar/'+webinar+'#room='+encodeURIComponent(room.data),
      },{onConflict:'lead_id,slot'});
      check(click.error);
      return reply({webinar,room:room.data});
    }
    if(body.action === 'resolve_sms_path') {
      const leadId = await personalPathLead(body.slug);
      const verifiedEmail = auth.user.email_confirmed_at ? auth.user.email?.trim().toLowerCase() : '';
      if(!leadId)throw new RequestError('This link is unavailable for your account.',404);
      const result = await db.from('prephub_leads')
        .select('id,lead_id,user_id,email,nurture_track,current_readiness_score').eq('id',leadId).maybeSingle();
      check(result.error);
      const record=result.data;
      if(!record || !(record.user_id===uid || !record.user_id && verifiedEmail && record.email===verifiedEmail))
        throw new RequestError('This link is unavailable for your account.',404);
      const ops=await db.from('lead_operations').select('archived_at,deleted_at').eq('lead_id',record.id).maybeSingle();
      check(ops.error);
      if(ops.data?.archived_at||ops.data?.deleted_at)throw new RequestError('This link is unavailable for your account.',404);
      if(!record.user_id) {
        const borrower=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{
          global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}
        });
        check((await borrower.rpc('claim_prephub_lead',{p_lead_id:record.lead_id})).error);
      }
      if(record.nurture_track==='dpa'&&Number(record.current_readiness_score)>=100){
        const tracked=await db.rpc('prephub_record_sms_landing',{p_lead:record.id,p_event:'application_open'});
        check(tracked.error);
      }
      return reply({leadId:record.id,leadReference:record.lead_id,
        destination:record.nurture_track==='dpa'&&Number(record.current_readiness_score)>=100?'application':'prephub'});
    }
    if (body.action === 'redeem_start') {
      if (!uuid(body.startId)) throw new RequestError('Application link is invalid or expired.',404);
      const redemption = await db.rpc('redeem_prephub_application_start',{p_start:body.startId,p_actor:uid});
      if (redemption.error?.code === 'P0002') throw new RequestError('Application link is invalid or expired.',404);
      check(redemption.error);
      return reply({leadId:redemption.data});
    }
    const configuredKey = Deno.env.get('PREPHUB_APPLICATION_ENCRYPTION_KEY');
    const storedKey = configuredKey ? null : await db.rpc('prephub_application_encryption_key');
    check(storedKey?.error);
    const rawKey = configuredKey || storedKey?.data;
    if (!rawKey) throw new RequestError('Secure storage is temporarily unavailable.',503);
    const key = await applicationKey(rawKey);

    if (body.coBorrowerToken !== undefined) {
      if (!uuid(body.coBorrowerToken)) throw new RequestError('This invitation is unavailable.',404);
      const recipient = auth.user.email?.trim().toLowerCase();
      if (!recipient || !auth.user.email_confirmed_at) throw new RequestError('Sign in with the verified email on your invitation.',403);
      const result = await db.from('prephub_application_coborrowers')
        .select('token,lead_id,user_id,revision,encrypted_payload,submitted_at').eq('token', body.coBorrowerToken).eq('recipient',recipient).maybeSingle();
      check(result.error);
      const row = result.data;
      if (!row || (row.user_id && row.user_id !== uid)) throw new RequestError('This invitation is unavailable.',404);
      const primary = await db.from('prephub_applications').select('user_id,submitted_at').eq('lead_id',row.lead_id).single();
      check(primary.error);
      if (primary.data.user_id === uid) throw new RequestError('The co-borrower must sign in separately.',403);
      const scope = 'co:'+row.token+':'+uid;
      const previous = row.encrypted_payload ? await decryptApplication(key,scope,row.encrypted_payload) : null;
      if (body.action === 'load') {
        if (row.encrypted_payload) await audit(row.lead_id,uid,'resumed');
        return reply({draft:previous?maskedCopy(previous.draft):{borrowers:[{email:recipient}],loan:{}},
          revision:row.revision,submittedAt:row.submitted_at,step:previous?.step||0,
          noticeVersion,consented:previous?.consent?.version===noticeVersion,lender,disclosuresUrl:disclosuresUrl.href});
      }
      if (!['save','submit'].includes(body.action)) throw new RequestError('Unknown application request.',400);
      if (primary.data.submitted_at) throw new RequestError('This application is already complete.',409);
      if (body.consent !== true || body.noticeVersion !== noticeVersion) throw new RequestError('Review and accept the current privacy notice.',400);
      const submit = body.action === 'submit';
      revisionAndStep(body);
      const draft = validatedDraft(body.draft);
      if (draft.borrowers.length !== 1) throw new RequestError('Only your own information belongs in this section.',400);
      const person = draft.borrowers[0];
      person.email = recipient;
      draft.loan = {};
      preparePerson(person,previous?.draft?.borrowers[0],lender);
      if (submit && (body.attested !== true || !readyPerson(person, lender))) throw new RequestError('Review your consent and complete your borrower information.',400);
      const consent = recordedConsent(previous,noticeVersion);
      const ciphertext = await encryptApplication(key,scope,{draft,step:body.step,consent,...(submit?{attestedAt:new Date().toISOString()}: {})});
      const saved = await db.rpc('save_prephub_coborrower',{
        invite:row.token,actor:uid,expected_revision:body.revision,ciphertext,submit_application:submit,
      }).single();
      if (saved.error?.code==='40001') throw new RequestError('The co-borrower information changed. Reload before saving.',409);
      check(saved.error);
      return reply({revision:saved.data.revision,submittedAt:saved.data.submitted_at});
    }


    if (['adminReview','adminExport','retryNotification'].includes(body?.action)) {
      if (!uuid(body.leadId)) throw new RequestError('Choose a lead record.', 400);
      const member = await db.from('manager_members').select('role,active').eq('user_id', uid).maybeSingle();
      check(member.error);
      if (!member.data?.active || member.data.role !== 'owner') throw new RequestError('Access denied.', 403);
      const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      if (claims.aal !== 'aal2') throw new RequestError('Complete two-factor authentication before opening applications.', 403);
      const result = await db.from('prephub_applications').select(metadata+',encrypted_payload')
        .eq('lead_id', body.leadId).not('submitted_at','is',null).maybeSingle();
      check(result.error);
      if (!result.data) throw new RequestError('No submitted application for this lead.', 404);
      const row = result.data;
      if (body.action === 'retryNotification') {
        return reply({notified: !!row.notification_sent_at || await notifyOwner(row.lead_id, row.submitted_at)});
      }
      const application = await decryptApplication(key, row.lead_id + ':' + row.user_id, row.encrypted_payload);
      if (body.action === 'adminReview') {
        await audit(row.lead_id, uid, 'reviewed');
        const preview = maskedCopy(application.draft);
        preview.borrowers = preview.borrowers.map(({ demographics, ...person }: any) => person);
        return reply({draft:preview, submittedAt:row.submitted_at, notified:!!row.notification_sent_at,
          canExport:!!lender && Deno.env.get('PREPHUB_MISMO_EXPORT_ENABLED') === 'true'});
      }
      if (!lender || Deno.env.get('PREPHUB_MISMO_EXPORT_ENABLED') !== 'true') throw new RequestError('LOS export is awaiting validation.', 409);
      const xml = exportMismo(application.draft, row.submitted_at);
      await audit(row.lead_id, uid, 'exported');
      return new Response(xml, {headers:{...headers,'Content-Type':'application/xml; charset=utf-8','Content-Disposition':'attachment; filename="mortgage-application.xml"'}});
    }

    const access = await db.from('prephub_application_access').select('lead_id').eq('user_id',uid).order('started_at',{ascending:false});
    check(access.error);
    const granted = access.data?.map(row=>row.lead_id).filter(uuid) || [];
    let leadQuery = db.from('prephub_leads').select('id,lead_id,user_id,first_name,last_name,email,phone,city,zip,home_price,intake_state:assessment->>state');
    leadQuery = granted.length
      ? leadQuery.or('nurture_track.eq.dpa,id.in.('+granted.join(',')+')')
      : leadQuery.eq('nurture_track','dpa');
    const verifiedEmail = auth.user.email_confirmed_at ? auth.user.email?.trim().toLowerCase() : '';
    if (verifiedEmail && body.action === 'load') {
      leadQuery = leadQuery.eq('email',verifiedEmail).or('user_id.is.null,user_id.eq.'+uid);
    } else {
      leadQuery = leadQuery.eq('user_id',uid);
    }
    if (uuid(body?.leadId)) leadQuery = leadQuery.eq('id',body.leadId);
    else if (clean(body?.leadReference, 100)) leadQuery = leadQuery.eq('lead_id',clean(body.leadReference, 100));
    else if (granted.length) leadQuery = leadQuery.eq('id',granted[0]);
    const lead = await leadQuery.order('created_at',{ascending:false}).limit(1).maybeSingle();
    check(lead.error);
    if (!lead.data) throw new RequestError('No application is linked to this account yet.', 404);
    const record = lead.data;
    const operation = await db.from('lead_operations').select('archived_at,deleted_at').eq('lead_id',record.id).maybeSingle();
    check(operation.error);
    if (operation.data?.deleted_at || operation.data?.archived_at) {
      throw new RequestError('This application record is unavailable.',404);
    }
    if (!record.user_id) {
      const borrower = createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{
        global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}
      });
      check((await borrower.rpc('claim_prephub_lead',{p_lead_id:record.lead_id})).error);
    }
    const row = await db.from('prephub_applications').select(metadata+',encrypted_payload')
      .eq('lead_id', record.id).eq('user_id', uid).maybeSingle();
    check(row.error);
    const scope = record.id + ':' + uid;
    const previous = row.data ? await decryptApplication(key, scope, row.data.encrypted_payload) : null;
    const joint = row.data ? await db.from('prephub_application_coborrowers')
      .select('token,recipient,user_id,encrypted_payload,submitted_at').eq('lead_id',record.id).maybeSingle() : null;
    check(joint?.error);
    const invitation = joint?.data;
    if (body.action === 'cancelCoBorrower') {
      if (!invitation) return reply({cancelled:true});
      if (row.data?.submitted_at) throw new RequestError('This application is already complete.',409);
      const removed = await db.from('prephub_application_coborrowers').delete()
        .eq('lead_id',record.id).is('user_id',null).select('token').maybeSingle();
      check(removed.error);
      if (!removed.data) throw new RequestError('The co-borrower already has saved information. Contact the team to change the invitation.',409);
      return reply({cancelled:true});
    }
    if (body.action === 'inviteCoBorrower') {
      if (!row.data || row.data.submitted_at || previous?.consent?.version !== noticeVersion) {
        throw new RequestError('Save your active draft before creating an invitation.',409);
      }
      const recipient = clean(previous.draft.borrowers[1]?.email,320).toLowerCase();
      if (!emailFormat.test(recipient) || recipient === auth.user.email?.toLowerCase()) {
        throw new RequestError('Use a different, valid email address for your co-borrower.',400);
      }
      if (invitation && invitation.recipient !== recipient) throw new RequestError('The existing invitation uses a different email.',409);
      if (invitation) return reply({coBorrowerToken:invitation.token,coBorrowerSubmitted:!!invitation.submitted_at});
      const created = await db.from('prephub_application_coborrowers').insert({lead_id:record.id,recipient})
        .select('token').single();
      if (created.error?.code === '23505') throw new RequestError('An invitation already exists. Reload your draft.',409);
      check(created.error);
      return reply({coBorrowerToken:created.data.token,coBorrowerSubmitted:false});
    }

    if (body.action === 'load') {
      if (row.data) await audit(record.id, uid, 'resumed');
      let draft;
      if (previous) {
        draft = maskedCopy(previous.draft);
        if (draft.borrowers.length > 1) draft.borrowers[1] = {email:draft.borrowers[1].email};
      }
      else {
        const workbook = await db.from('prephub_credit_workbooks').select('content').eq('lead_id',record.id).eq('user_id',uid).maybeSingle();
        check(workbook.error);
        const household = workbook.data?.content?.household_income;
        const samePerson = (first: unknown, last: unknown) =>
          clean(first).toLowerCase() === clean(record.first_name).toLowerCase() &&
          clean(last).toLowerCase() === clean(record.last_name).toLowerCase();
        const people = household?.employment_history?.people;
        const workProfile = Array.isArray(people) ? people.find((person: any) => samePerson(person.name, person.lastName)) : null;
        const entries = Array.isArray(workProfile?.entries) ? workProfile.entries : [];
        const employment = entries.filter((entry: any) =>
          ['job','self','military'].includes(entry.type) && clean(entry.name)).slice(0,16).map((entry: any) => ({
          name:clean(entry.name),position:clean(entry.title),start:clean(entry.start,10),end:clean(entry.end,10),
          status:entry.current ? 'Current' : 'Previous',selfEmployed:entry.type === 'self' ? 'Yes' : 'No',
        }));
        const income = Array.isArray(household?.people) ? household.people.find((person: any) =>
          samePerson(person.fields?.name,person.fields?.['last-name'])) : null;
        const fields = income?.fields;
        const current = employment.filter((entry: any) => entry.status === 'Current');
        if (fields && current.length === 1) {
          const multiplier: Record<string,number> = {weekly:52/12,biweekly:26/12,semimonthly:2,monthly:1};
          const monthly = income.type === 'self' ? Number(fields.profit)/12 : income.type !== 'w2' ? 0
            : income.pay === 'hourly' ? Number(fields.rate)*Number(fields.hours)*52/12 : Number(fields.gross)*multiplier[fields.frequency];
          if (Number.isFinite(monthly) && monthly > 0) current[0].monthly=monthly.toFixed(2);
        }
        draft = {borrowers:[{firstName:record.first_name,lastName:record.last_name,email:record.email,phone:record.phone,employment}],
          loan:{city:record.city,postal:record.zip,value:record.home_price || ''}};
      }
      const savedState = clean(record.intake_state || draft.loan?.state, 20).toUpperCase();
      const leadState = ['FL','FLORIDA'].includes(savedState) ? 'FL'
        : ['GA','GEORGIA'].includes(savedState) ? 'GA' : null;
      return reply({
        leadId:record.id, leadState, draft, revision:row.data?.revision || 0, submittedAt:row.data?.submitted_at || null,
        step:previous?.step || 0, noticeVersion, coBorrowerToken:invitation?.token, coBorrowerSubmitted:!!invitation?.submitted_at,
        consented:previous?.consent?.version === noticeVersion, lender, disclosuresUrl:disclosuresUrl.href,
      });
    }
    if (!['save','submit'].includes(body.action)) throw new RequestError('Unknown application request.',400);
    if (body.consent !== true || body.noticeVersion !== noticeVersion) throw new RequestError('Review and accept the current electronic records notice.',400);
    const submit = body.action === 'submit';
    if (row.data?.submitted_at && submit) {
      const notified = !!row.data.notification_sent_at || await notifyOwner(record.id,row.data.submitted_at);
      return reply({revision:row.data.revision,submittedAt:row.data.submitted_at,notified});
    }
    const draft = validatedDraft(body.draft);
    revisionAndStep(body);
    const person = draft.borrowers[0];
    preparePerson(person,previous?.draft?.borrowers[0],lender);
    let jointConsent = null;
    if (draft.borrowers.length === 2) {
      const email = clean(draft.borrowers[1].email,320).toLowerCase();
      if (invitation && invitation.recipient !== email) throw new RequestError('The active invitation uses a different email address.',409);
      draft.borrowers[1] = {email};
      if (submit) {
        if (!invitation?.submitted_at || !invitation?.user_id || !invitation?.encrypted_payload) {
          throw new RequestError('Your co-borrower must submit their separately signed information first.',409);
        }
        const coBorrower = await decryptApplication(key,'co:'+invitation.token+':'+invitation.user_id,invitation.encrypted_payload);
        if (coBorrower.consent?.version !== noticeVersion || !coBorrower.attestedAt) {
          throw new RequestError('Your co-borrower has not accepted the current privacy notice.',409);
        }
        draft.borrowers[1] = coBorrower.draft.borrowers[0];
        jointConsent = {consent:coBorrower.consent,attestedAt:coBorrower.attestedAt};
      }
    } else if (invitation) throw new RequestError('Resolve your active co-borrower invitation before switching to an individual application.',409);
    if (submit && (body.attested !== true || !readyPerson(person, lender))) {
      throw new RequestError('Review the consent and required borrower details.',400);
    }
    const payload = {
      draft, step:body.step, consent:recordedConsent(previous,noticeVersion),
      ...(submit ? {attestedAt:new Date().toISOString(),jointConsent} : {}),
    };
    const ciphertext = await encryptApplication(key, scope, payload);
    const saved = await db.rpc('save_prephub_application',{
      target_lead:record.id,actor:uid,expected_revision:body.revision,ciphertext,submit_application:submit,
    }).single();
    if (saved.error?.code === '40001') throw new RequestError('This application changed in another window. Reload before saving.',409);
    check(saved.error);
    const status = saved.data as {revision:number; submitted_at:string|null; notification_sent_at:string|null};
    const notified = status.submitted_at
      ? !!status.notification_sent_at || await notifyOwner(record.id,status.submitted_at)
      : false;
    return reply({revision:status.revision,submittedAt:status.submitted_at,notified});
  } catch(error) {
    if (error instanceof RequestError) return reply({error:error.message},error.status);
    return reply({error:'The application request could not be completed.'},503);
  }
});
