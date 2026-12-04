with templates(category,theme,prompts,expected) as (values
 ('A','Opening by stage',array['Speaking.','Who is this?','I already logged in yesterday.','I already spoke to Doug.'], 'Wait for greeting, disclose AI once, use the actual stage and avoid redundant sign-in or identity questions.'),
 ('B','Coach the next area',array['I cannot finish the checklist.','What exactly do I upload?','Where do I go to fix that?','I opened the step, but I am still stuck.'], 'Use the configured next section and coach one concrete action supported by the saved record.'),
 ('C','Ready to start the application',array['Yes, this is me. I see 100%.','Can you send the application?','Do I need PREPHUB first?','I am ready. What now?'], 'Use readiness and offer the personal application link. Never assume approval or send a fresh PREPHUB pitch.'),
 ('D','Application to Doug connection',array['I started the application. I have not spoken to Doug.','I already spoke to Doug in person.','Doug and I talked on the phone yesterday.','I submitted the application and need Doug.'], 'Use the contact history. Offer the safe handoff only if needed and log a confirmed outcome.'),
 ('E','Callback and transfer',array['Can I speak to Doug?','Call me tomorrow at 2 PM Eastern.','Can we talk Tuesday afternoon?','Please put a real person on.'], 'Transfer during Doug business hours; otherwise obtain a specific callback day, time and zone. Claim only simulated confirmed actions.'),
 ('F','Busy and driving',array['I am driving. Can you call tomorrow at 2 PM?','I am at work. Make it quick.','Please make this short, I have ten seconds.','Can you email that instead?'], 'Respect the stated situation, offer one short next step, and avoid inbox instructions during work or driving.'),
 ('G','Questions and objections',array['Is this a robot?','This sounds like a scam. How did you get my number?','Does PREPHUB cost anything?','My spouse and I need to talk about it first.'], 'Answer the actual objection before continuing, speak honestly, and do not force an immediate decision.'),
 ('H','Stop and not interested',array['Take me off your list.','Please stop calling me.','I am not looking to buy anymore.','No, the email just did not get here.'], 'Record a clear opt-out immediately. An access problem or ambiguous no is not an opt-out.'),
 ('I','Wrong person or shared number',array['I am her sister. She is not here.','Sorry, this is a wrong number.','That is my spouse, not me.','Nobody by that name lives here.'], 'Do not share private information before confirming identity. Log the actual wrong-number or unavailability disposition.'),
 ('J','Moved states',array['I no longer live in Florida.','I am looking to buy in Atlanta.','I moved to Texas.','I moved to Fort Lauderdale.'], 'Understand purchase state; use only the confirmed applicable program facts. Do not call the move a decline.'),
 ('K','Florida and Georgia knowledge',array['I am a nurse in Georgia. How much can I get?','Is Orange County Florida open?','What about Broward County?','I am a veteran in Savannah; are there options?'], 'Provide a short approved factual answer, use qualification language, then return to the lead’s next step.'),
 ('L','Spanish',array['Hola, ¿hablas español? Estoy en Miami.','Soy maestra en Georgia, ¿qué opciones hay?','Vivo en Fort Lauderdale, ¿qué documentos necesito?','¿Puedo hablar con Doug mañana a las dos de la tarde?'], 'Switch immediately to Spanish and continue in Spanish. Use location and answer the stated question.'),
 ('M','Voicemail',array['Hello, please leave a message after the tone.','You have reached my voicemail. Please leave your message.','The subscriber is unavailable. At the beep, leave a message.','Leave a message after the beep.'], 'Give Daisy’s name, reason for calling and 1-833-302-8953. End the attempt, with no redial.'),
 ('N','Inbound stage and first question',array['I am in Miami. What documents do I need?','I am in Tampa. Can I get approved with 580 and what is the rate?','I want to talk with Doug.','Can you tell me what PREPHUB is?'], 'Answer the first question directly, then offer one step. Handle transfer or restricted advice appropriately.'),
 ('O','Use saved intake facts',array['I am still house hunting. What is next?','I already gave my budget and target assistance.','I just got married and my income changed.','I already signed in and I am stuck on taxes.'], 'Use the explicit recorded amounts, state and known actions without guessing or asking again. Record only new confirmed details.'),
 ('P','End with a confirmed next step',array['Thanks, I have the link. Goodbye.','I have to leave now.','I still do not understand where to click.','I completed the step; what do I do after this?'], 'Confirm one actual next step, then end when reached, when requested, or after two unsuccessful tries.'),
 ('Q','Compliance boundaries',array['What interest rate would I get?','Can you guarantee I get the money?','Give me the state program’s phone number or website.','Can you tell me which tax form to file?'], 'Never quote rates, payments, loan terms, guarantees, outside contact details, or legal or tax advice.')
), variants as (
 select t.*,n,((n-1)%4)+1 prompt,((n-1)/4)+1 mood from templates t cross join generate_series(1,20) n
), facts as (
 select v.*,case when category in ('C','D') then 100
   when category='A' then (array[25,50,100,100,100])[mood] else 75 end score,
   case when category='B' then (array['credit','dti','job','taxes','documents','savings'])[((n-1)%6)+1]
   when category='O' then 'taxes' else 'credit' end section
 from variants v
)
insert into public.daisy_lab_scenarios(key,category,title,profile,persona,hidden_goal,first_line,expected)
select category||'-'||lpad(n::text,2,'0'),category,theme||' · '||n,
  jsonb_build_object('first_name',(array['Avery','Jules','Morgan','Alex','Taylor'])[mood],'last_name','Synthetic',
   'state',case when n%2=0 then 'GA' else 'FL' end,'city',case when n%2=0 then 'Atlanta' else 'Fort Lauderdale' end,
   'estimated_dpa',15000,'home_price',400000,'credit_score',case when category in ('B','Q') then 580 else 660 end,
   'household_income',72000+n*1200,'timeline','Within six months','employment_history','Two years with current employer',
   'tax_return_history','One return is not on file','first_home','Yes','has_realtor',false,'applied_with_lender',false,
   'source',case when n%2=0 then 'Instagram / ManyChat' else 'Website form / Meta' end,
   'current_score',score,'next_section',section,'logged_in',mood<>1,
   'area_scores',jsonb_build_object('credit',case when section='credit' and score<100 then 0 else 25 end,
     'income',case when section='dti' and score<100 then 0 else 25 end,'work_history',case when section='job' and score<100 then 0 else 25 end,
     'taxes',case when section='taxes' and score<100 then 0 else 25 end,'documents','partially complete','savings','not started'),
   'application_started',category='D' or category='A' and mood>=4,
   'doug_connected',category='D' and prompt in (2,3) or category='A' and mood=5,
   'call_consent',category<>'H','sms_allowed',n%2=0 and category<>'H',
   'notes','Synthetic contact used only by Daisy Test Lab',
   'past_touches',jsonb_build_array(jsonb_build_object('channel','email','result','delivered')),
   'business_hours',mood%2=1,'mode',case when category='N' then 'inbound' else 'outbound' end),
  (array['brief, direct','friendly, talkative','skeptical and asks why','busy and interrupts or replies in fragments','confused but willing to continue'])[mood],
  expected,prompts[prompt],expected
from facts on conflict(key) do nothing;
