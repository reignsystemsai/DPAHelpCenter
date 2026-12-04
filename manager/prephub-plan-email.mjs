import {dpaStateOffer} from "./dpa-state-offer.mjs";
import { renderDpaEmail, dpaEmailButton, escapeDpaEmail as escapeHtml } from "./dpa-email-brand.mjs";
import { reel01EmailHtml,reel01EmailText } from "./nurture-templates.mjs";

const prepHubWebinarId = "7cc7ff7d-cba0-4192-88cb-ce6870ad9152";
const prepHubWebinarUrl = `https://www.dpahelpcenter.com/webinar/${prepHubWebinarId}`;
const douglasInstagramUrl = "https://www.instagram.com/douglasrthompson/";
const prepHubIntroduction = "PREPHUB turns your score into a personal plan for buying your first home. Watch the two-minute intro, then log in and take your first step.";
const firstTimeBuyerPrograms = [
  { state: "Florida", amount: "$35,000", name: "Florida Hometown Heroes" },
  { state: "Georgia", amount: "$12,500", name: "Georgia Dream PEN/CHOICE" },
];
const assistanceAvailability = "Program rules and funding availability apply.";

export function preparationEmailHtml(firstName,score,focusAreas,loginUrl,publisher) {
  const offer = dpaStateOffer(publisher.state);
  score = Math.min(100, Math.max(0, Number(score) || 0));
  const focusDetails = {
    credit: {
      title: "Prepare your credit",
      description: "Strengthen your credit profile and work toward the 640+ range used by many DPA programs.",
    },
    dti: {
      title: "Improve your debt-to-income position",
      description: "Review your income, monthly debts, and buying power so you know exactly what to work on.",
    },
    job: {
      title: "Document your work history",
      description: "Organize your stable work, school, military, or other qualifying income history.",
    },
    taxes: {
      title: "Prepare your tax records",
      description: "Gather the tax returns and income records your homebuying team may need to review.",
    },
  };
  const keys = focusAreas.filter(key => Object.hasOwn(focusDetails,key));
  const areas = keys.length ? keys : Object.keys(focusDetails);
  const focusRows = areas.map((key, index) => {
    const item = focusDetails[key];
    const bottomPadding = index > 0 && index === areas.length - 1 ? "18px" : "9px";
    return `<tr>
      <td width="42" valign="top" style="padding:9px 0 ${bottomPadding} 18px;">
        <div style="width:32px;height:32px;line-height:32px;border-radius:50%;background:#081f5c;color:#ffffff;text-align:center;font-size:13px;font-weight:900;">${index + 1}</div>
      </td>
      <td valign="top" style="padding:9px 18px ${bottomPadding} 10px;">
        <div style="margin:0 0 3px;font-size:15px;font-weight:900;color:#081f5c;">${escapeHtml(item.title)}</div>
        <div style="font-size:13px;line-height:1.5;color:#52617c;">${escapeHtml(item.description)}</div>
      </td>
    </tr>`;
  });

  return renderDpaEmail({...publisher,title:firstName + ", you’re not denied. You’re just a little unprepared.",
    eyebrow:"YOUR PREPHUB PLAN",bodyHtml:`

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 26px;background:#eef5ff;border-radius:16px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                        <tr>
                          <td style="font-size:16px;line-height:1.35;font-weight:900;color:#081f5c;">Your first-time homebuyer readiness score is</td>
                          <td align="right" style="font-size:24px;font-weight:900;color:#d22630;">${score}%</td>
                        </tr>
                      </table>
                      <div style="height:10px;margin-top:11px;background:#d9e2ef;border-radius:99px;overflow:hidden;">
                        <div style="width:${score}%;height:10px;background:#d22630;border-radius:99px;"></div>
                      </div>
                    </td>
                  </tr>
                </table>

                <h2 style="margin:0 0 8px;font-size:24px;line-height:1.2;color:#081f5c;">You&rsquo;re closer than you think.</h2>
                <p style="margin:0 0 15px;font-size:16px;line-height:1.5;color:#52617c;">${prepHubIntroduction}</p>
                  ${dpaEmailButton(offer.headline,prepHubWebinarUrl)}${offer.qualifier ? `<p style="font-size:12px">${offer.qualifier}</p>` : ""}

                <div style="margin:0 0 16px;padding:14px 16px;border-radius:12px;background:#fff3f4;color:#203765;font-size:14px;line-height:1.45;">
                  <h2 style="margin:0 0 8px;font-size:17px;color:#081f5c;">Down payment / closing costs assistance</h2>
                  ${firstTimeBuyerPrograms.map(({ state, amount, name }) => `<p style="margin:0 0 6px;"><strong>${state} · Up to ${amount}</strong> through ${name} for those who qualify.</p>`).join("")}
                  <p style="margin:0;font-size:13px;">${assistanceAvailability}</p>
                </div>

                <h2 style="margin:0 0 10px;font-size:19px;line-height:1.2;font-weight:900;color:#081f5c;">What to work on first</h2>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f6f8fb;border-radius:16px;">
                  ${focusRows[0]}
                  <tr>
                    <td colspan="2" style="padding:3px 18px 14px;">
                      ${dpaEmailButton("Log in to PREPHUB",loginUrl,{secondary:true})}
                    </td>
                  </tr>
                  ${focusRows.slice(1).join("")}
                </table>

                ${reel01EmailHtml}
                <p style="margin:18px 0 0;text-align:center;"><a href="${douglasInstagramUrl}" aria-label="Instagram" style="display:inline-block;padding:8px;">Follow Doug on Instagram</a></p>

                <p style="font-size:12px">Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.</p>
  `});
}

export function preparationEmailText(firstName,score,focusAreas,loginUrl,state) {
  const focusDetails = {
    credit: "Prepare your credit: strengthen your credit profile and work toward the 640+ range used by many DPA programs.",
    dti: "Improve your debt-to-income position: review your income, monthly debts, and buying power.",
    job: "Document your work history: organize your stable work, school, military, or other qualifying income history.",
    taxes: "Prepare your tax records: gather the tax returns and income records your homebuying team may need to review.",
  };
  const keys = focusAreas.filter(key => Object.hasOwn(focusDetails,key));
  const areas = keys.length ? keys : Object.keys(focusDetails);
  const [firstFocus, ...otherFocus] = areas.map((key, index) => `${index + 1}. ${focusDetails[key]}`);

  return `PREPHUB by DPA Help Center

${firstName}, you're not denied. You're just a little unprepared.

Your first-time homebuyer readiness score is ${score}%.

You’re closer than you think.
${prepHubIntroduction}

${dpaStateOffer(state).headline}
${dpaStateOffer(state).qualifier}
${prepHubWebinarUrl}

DOWN PAYMENT / CLOSING COSTS ASSISTANCE
${firstTimeBuyerPrograms.map(({ state, amount, name }) => `${state} · Up to ${amount} through ${name} for those who qualify.`).join("\n")}
${assistanceAvailability}

WHAT TO WORK ON FIRST
${firstFocus}

Log in to PREPHUB
${loginUrl}
${otherFocus.length ? `\n${otherFocus.join("\n")}\n` : ""}

Instagram
${douglasInstagramUrl}

${reel01EmailText}

Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.`;
}

