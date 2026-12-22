// Lead-facing copy for the monthly PREPHUB Live email sequence.
export const emailDesign = {
  invite28: {
    subject:"Save your seat for PREPHUB Live", preheader:"{{first_name}}, you're invited — live and free.",
    headline:"You're invited to PREPHUB Live", kicker:"YOU'RE INVITED",
    body:"Live with our team. We'll walk through what to work on next in PREPHUB and answer your questions on the spot.",
    button:"Save my seat", link:"register",
  },
  invite21: {
    subject:"Three weeks until PREPHUB Live", preheader:"Bring the question that's holding you back.",
    headline:"Three weeks until PREPHUB Live", kicker:"3 WEEKS AWAY",
    body:"Bring the one question that's holding you back from your first home. We'll answer it live.",
    button:"Save my seat", link:"register",
  },
  invite14: {
    subject:"Two weeks until PREPHUB Live", preheader:"See exactly what to finish next.",
    headline:"Two weeks to go, {{first_name}}", kicker:"2 WEEKS AWAY",
    body:"See exactly what to finish next to move your readiness score up — step by step.",
    button:"Save my seat", link:"register",
  },
  invite7: {
    subject:"PREPHUB Live is one week away", preheader:"Your seat is one tap away.",
    headline:"Next Tuesday: PREPHUB Live", kicker:"1 WEEK AWAY",
    body:"Your seat is one tap away. Come with questions — leave with your next step.",
    button:"Save my seat", link:"register",
  },
  tomorrowEmail: {
    subject:"Tomorrow, 7 PM ET | PREPHUB Live", preheader:"Save this email — your link is inside.",
    headline:"Tomorrow night, {{first_name}}", kicker:"TOMORROW",
    body:"Here's your link. Save this email so it's one tap away tomorrow.",
    button:"Join the PREPHUB Live Room", link:"join",
  },
  todayEmail: {
    subject:"Tonight at 7 PM ET | PREPHUB Live", preheader:"We start right at 7.",
    headline:"Tonight at 7 PM ET", kicker:"TONIGHT",
    body:"We start right at 7. Join from your phone or computer — no download needed.",
    button:"Join the PREPHUB Live Room", link:"join",
  },
  replay: {
    subject:"Watch the PREPHUB Live replay", preheader:"Missed it? Watch on your time.",
    headline:"Missed it? Here's the replay", kicker:"REPLAY",
    body:"Watch when you have time, then pick up your next PREPHUB step.",
    button:"Watch the replay", link:"replay",
  },
  thanks: {
    subject:"Thanks for joining PREPHUB Live", preheader:"Your next step is waiting.",
    headline:"Thanks for joining, {{first_name}}", kicker:"YOU WERE THERE",
    body:"Keep the momentum going — your next step is waiting in PREPHUB.",
    button:"Open my next step", link:"prephub",
  },
};

const master = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{subject}}</title></head>
<body style="margin:0;padding:0;background:#F3F6FB;">
<div style="display:none;max-height:0;overflow:hidden;">{{preheader}}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F6FB;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e3e9f4;">
<tr><td style="background:#07122B;padding:30px 36px 32px;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;letter-spacing:3px;color:#ffffff;">DPA HELP CENTER &nbsp;·&nbsp; PREP<span style="color:#D22630;">HUB</span> LIVE</div>
<div style="width:44px;height:3px;background:#D22630;margin:16px 0 18px;line-height:3px;font-size:0;">&nbsp;</div>
<div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.2;color:#ffffff;">{{headline}}</div>
</td></tr>
<tr><td style="padding:30px 36px 8px;text-align:center;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:3px;color:#D22630;">{{kicker}}</div>
<div style="font-family:Georgia,'Times New Roman',serif;font-size:34px;line-height:1.15;color:#07122B;margin-top:8px;">{{event_day}}</div>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#4a5573;margin-top:6px;">7:00 PM ET &nbsp;·&nbsp; Live &nbsp;·&nbsp; Free &nbsp;·&nbsp; Phone or computer</div>
</td></tr>
<tr><td style="padding:22px 44px 6px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#07122B;text-align:center;">{{body}}</td></tr>
<tr><td align="center" style="padding:20px 36px 8px;">
<a href="{{button_link}}" style="display:inline-block;background:#D22630;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;text-decoration:none;padding:16px 34px;border-radius:12px;">{{button_text}}</a>
</td></tr>
{{secondary}}
<tr><td style="padding:18px 44px 30px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:15px;color:#4a5573;text-align:center;">Every step gets you closer to the keys to your first home.</td></tr>
<tr><td style="padding:0 36px;"><div style="height:1px;background:#eef1f7;line-height:1px;font-size:0;">&nbsp;</div></td></tr>
<tr><td style="padding:18px 36px 26px;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#07122B;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:40px;height:40px;background:#07122B;border-radius:20px;text-align:center;vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;color:#ffffff;">DPA</td>
<td style="padding-left:12px;"><b>DPA Help Center</b><br><span style="color:#6b7894;">PREPHUB · first-time homebuyer preparation</span></td></tr></table>
</td></tr>
</table>
<div style="max-width:600px;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;line-height:1.6;color:#9aa4ba;text-align:center;padding:16px 20px;">DPA Help Center · NMLS #2927423 · Equal Housing Opportunity<br>30 N Gould St, Ste R, Sheridan, WY 82801<br><a href="{{unsubscribe_link}}" style="color:#9aa4ba;">Unsubscribe</a></div>
</td></tr></table></body></html>`;
const secondary = `<tr><td align="center" style="padding:6px 36px 0;"><a href="{{prephub_link}}" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#07122B;text-decoration:underline;">Open my next PREPHUB step</a></td></tr>`;
const escape = value => String(value).replace(/[&<>"']/g, character =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[character]);

export function emailEditorBody(key) {
  const item = emailDesign[key];
  return item.body + "\n\n" + item.button + ": {{" + item.link + "}}";
}

export function renderBrandedEmail(key, edit, links, firstName) {
  const design = emailDesign[key];
  const params = {
    first_name: firstName?.trim() || "there",
    event_day: links.date, date: links.date,
    seat_link: links.register, room_link: links.join, replay_link: links.replay,
    prephub_link: links.prephub, unsubscribe_link: links.unsubscribe,
    register: links.register, join: links.join, replay: links.replay, prephub: links.prephub,
  };
  const merge = (value, values = params) => value.replace(/\{\{([a-z_]+)\}\}/g,
    (match, key) => Object.hasOwn(values,key) ? values[key] : match);
  const content = edit?.body?.split("\n").filter(line =>
    !/^.*:\s*\{\{(?:register|join|replay|prephub)\}\}\s*$/.test(line)
  ).join("\n").trim() || design.body;
  const subject = merge(edit?.subject ?? design.subject);
  const body = merge(content);
  const fields = {
    subject: escape(subject), preheader: escape(merge(design.preheader)),
    headline: escape(merge(design.headline)), kicker: escape(design.kicker),
    event_day: escape(params.event_day), body: escape(body).replace(/\n/g,"<br>"),
    button_text: escape(design.button), button_link: escape(links[design.link]),
    secondary: key === "replay" ? merge(secondary,{prephub_link:escape(params.prephub_link)}) : "",
    unsubscribe_link: escape(params.unsubscribe_link),
  };
  const html = merge(master,fields);
  return {subject,html: links.pixel ? html.replace("</body>",'<img src="'+escape(links.pixel)+'" width="1" height="1" alt="" style="display:none"></body>') : html,
    text:[merge(design.headline), params.event_day+" · 7:00 PM ET", body, design.button+": "+links[design.link],
      ...(key==="replay"?["Open my next PREPHUB step: "+links.prephub]:[]),
      "Every step gets you closer to the keys to your first home.",
      "DPA Help Center · PREPHUB · first-time homebuyer preparation",
      "DPA Help Center · NMLS #2927423 · Equal Housing Opportunity",
      "30 N Gould St, Ste R, Sheridan, WY 82801", "Unsubscribe: "+links.unsubscribe].join("\n\n")};
}
