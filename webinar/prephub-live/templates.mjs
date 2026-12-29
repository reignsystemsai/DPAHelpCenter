import { SPECIALIST_LINES } from "../../manager/specialist-signature.mjs";
import {dpaStateOffer,dpaOfferSummary} from "../../manager/dpa-state-offer.mjs";
import { approvedCopy } from "./approved-copy.mjs";

export const REEL_02 = "https://www.instagram.com/reel/DgbuMNQxFR2/";
export const HOST_PHOTO = "https://www.dpahelpcenter.com/webinar/prephub-live/doug.jpg";
const INSTAGRAM = "https://www.instagram.com/douglasrthompson/";
const highlight = id => "https://www.instagram.com/stories/highlights/"+id+"/";
const escape = value => String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const zone = "America/New_York";
const date = (event, weekday, month = "short") => new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday,month,day:"numeric"}).format(event);
const day = event => new Intl.DateTimeFormat("en-US",{timeZone:zone,day:"numeric"}).format(event);
const ordinal = n => n + (n>=11&&n<=13?"th":({1:"st",2:"nd",3:"rd"})[n%10]||"th");
const link = (url,label) => '<a href="'+escape(url)+'">'+escape(label)+'</a>';

export function renderLivePiece(key,input) {
  const piece = approvedCopy[key];
  if (!piece) throw Error("Unknown live webinar piece");
  const event = Number(input.event);
  const long = date(event,"long","long");
  const short = date(event,"short");
  const monthDay = date(event);
  const photo = input.photo || HOST_PHOTO;
  const portrait = '<td style="padding-right:12px"><img src="'+escape(photo)+'" width="52" height="52" alt="Douglas Thompson" style="display:block;border-radius:50%;object-fit:cover"></td>';
  const highlights = [
    input.state==="FL"&&link(highlight("18122212864960887"),"Florida highlight")
  ].filter(Boolean).join(" · ");
  const render = value => value.replace(/Tuesday, December 29|Tue, Dec 29|Tue Dec 29|Dec 29|29th|MON, DEC 28|TUE, DEC 29/g, matched=>({
    "Tuesday, December 29":long,"Tue, Dec 29":short,"Tue Dec 29":short,"Dec 29":monthDay,"29th":ordinal(Number(day(event))),
    "MON, DEC 28":date(event-86400000,"short").toUpperCase(),"TUE, DEC 29":short.toUpperCase()
  })[matched]);
  const markup = {
    portrait, specialist:SPECIALIST_LINES, stateHighlights:highlights, stateOffer:escape(dpaOfferSummary(dpaStateOffer(input.state))),
    follow:link(INSTAGRAM,"Follow us on Instagram"),
    highlight:link(highlight("17928578454446765"),"PREPHUB highlight")
  };
  let html=piece.html;
  if(input.publicRegistration&&key==="register") {
    html=html.replace('id="register-live"', 'id="register-live" class="public-webinar-form"')
      .replace('font-style: italic; font-weight: 600; color: #FF6B76','font-style: italic; font-weight: 600; color: #FFFFFF')
      .replace('name="first_name"', 'name="first_name" maxlength="80" autocomplete="given-name"')
      .replace('name="email"', 'name="email" maxlength="254" autocomplete="email"')
      .replace('<label style="display: flex; flex-direction: column; gap: 6px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em">YOUR #1 QUESTION',
        '<label class="public-webinar-phone">PHONE NUMBER<input type="tel" name="phone" inputmode="tel" autocomplete="tel" maxlength="30" placeholder="(555) 123-4567" required></label><label style="display: flex; flex-direction: column; gap: 6px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em">YOUR #1 QUESTION')
      .replace('You’re signed in from your email link, so we already have your details. Confirm and you’re in.',
        'New to PREPHUB? Join me for a free walkthrough and bring your questions about getting ready to buy your first home.');
  }
  if(input.publicRegistration&&key==="confirmation")
    html=html.replace('color: #FF6B76','color: #FFFFFF')
      .replace('Log in to PREPHUB and look at your next step, so we can talk about it.',
        'Bring a question about getting ready to buy your first home.')
      .replace('I’ll remind you the day before and one hour before.','Save your join link or add the webinar to your calendar.');
  const content = render(html).replace(/\{\{(\w+)\}\}/g,(_,name)=>markup[name]??escape(name==="reel"?REEL_02:input[name]??""))
    .replaceAll("[First name]",escape(input.first||"there"));
  const preheader=piece.preheader?render(piece.preheader):"";
  return {
    label:piece.label,subject:piece.subject?render(piece.subject):"",preheader,
    html:(preheader?'<div style="display:none;max-height:0;overflow:hidden">'+escape(preheader)+'</div>':"")+content
  };
}

export function liveCalendar(event) {
  const toICS = t => new Date(t).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
  const start=toICS(event),end=toICS(event+3600000);
  const title="PREPHUB Live";
  const google="https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:title,dates:start+"/"+end,details:"Your personal join link is in the PREPHUB Live confirmation email."});
  return {google,calendar:"data:text/calendar;charset=utf-8,"+encodeURIComponent([
    "BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//DPA Help Center//PREPHUB Live//EN","BEGIN:VEVENT",
    "UID:prephub-live-"+start+"@dpahelpcenter.com","DTSTAMP:"+start,"DTSTART:"+start,"DTEND:"+end,
    "SUMMARY:"+title,"DESCRIPTION:Your personal join link is in your confirmation email.","END:VEVENT","END:VCALENDAR",""
  ].join("\r\n"))};
}

export function liveText(key,event,join,replay) {
  const when=date(event,"short");
  const stop=" Reply STOP to opt out.";
  return ({
    confirmed:"DPA Help Center: You’re in for PREPHUB Live with Doug, "+when+" at 7 PM ET. Join link: "+join,
    "1d":"DPA Help Center: Tomorrow at 7 PM ET: PREPHUB Live with Doug. Bring your question. "+join,
    "1h":"DPA Help Center: We go live in 1 hour. Your link: "+join,
    start:"DPA Help Center: Doug is live now. Tap to join: "+join,
    replay:"DPA Help Center: Missed PREPHUB Live? Watch the replay: "+replay
  })[key]+stop;
}
