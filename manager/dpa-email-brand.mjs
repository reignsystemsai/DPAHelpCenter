import { COMPANY_LEGAL, COMPANY_LICENSE, SPECIALIST_LINES } from "./specialist-signature.mjs";
const site = "https://www.dpahelpcenter.com";
export const escapeDpaEmail = value => String(value ?? "").replace(/[&<>"']/g, character =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[character]);

function safeLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

export function dpaEmailButton(label, destination, { secondary = false } = {}) {
  const url = safeLink(destination);
  if (!url) return "";
  const color = secondary ? "#021124" : "#D22630";
  return `<a href="${escapeDpaEmail(url)}" style="display:inline-block;margin:0 12px 10px 0;background:${color};color:#FFFFFF;text-decoration:none;font-weight:800;font-size:15px;letter-spacing:0.06em;padding:14px 24px;border-radius:4px">${escapeDpaEmail(label)}</a>`;
}

export function renderDpaEmail({ title, preheader = "", eyebrow = "PREPHUB", bodyHtml = "",
  actions = [], closing = false, address, unsubscribeUrl } = {}) {
  const unsubscribe = safeLink(unsubscribeUrl);
  if (!address?.trim() || !unsubscribe) throw new Error("DPA email requires a publisher address and unsubscribe link");
  const buttons = actions.map(({ label, url }, i) => dpaEmailButton(label, url, { secondary: i > 0 })).join("");
  return `
    <div style="width:100%;max-width:640px;box-sizing:border-box;margin:0 auto;background:#EFF5FF;font-family:Inter,Arial,sans-serif;color:#021124;padding:24px 0">
      <div style="display:none;max-height:0;overflow:hidden">${escapeDpaEmail(preheader)}</div>
      <div style="margin:0 24px;background:#FFFFFF;border-radius:6px;overflow:hidden">
        <div style="background:#021124 linear-gradient(#021124,#021124);padding:28px 40px">
          <img src="https://www.dpahelpcenter.com/assets/logo/dpa-help-center-navy-tile.png" alt="DPA HELP CENTER" width="128" height="72" style="display:block;border:0;color:#FFFFFF;font:800 16px/1.2 Arial,sans-serif">
        </div>
        <div style="padding:32px 40px 0">
          <div style="font-size:12px;letter-spacing:0.28em;color:#5B6A8E;font-weight:600">${escapeDpaEmail(eyebrow)}</div>
          <h1 style="margin:12px 0 0;font-family:Gelasio,Georgia,serif;font-weight:700;font-size:34px;line-height:1.1;color:#021124">${escapeDpaEmail(title)}</h1>
          <div style="height:2px;width:56px;background:#D22630;margin:18px 0 0"></div>
        </div>
        <div style="padding:24px 40px 36px;font-size:16px;line-height:1.6">
          ${bodyHtml}
          ${buttons ? `<div style="margin-top:20px">${buttons}</div>` : ""}
          ${closing ? `<p style="margin:16px 0 0">${SPECIALIST_LINES}</p>` : ""}
        </div>
      </div>
      <div style="padding:20px 40px 0;font-size:11px;line-height:1.6;color:#5B6A8E;text-align:center">
        ${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>
        ${escapeDpaEmail(address)} · <a href="${escapeDpaEmail(unsubscribe)}">Unsubscribe</a> · <a href="${site}/privacy/">Privacy</a> · <a href="${site}/sms-terms/">SMS terms</a>
      </div>
    </div>`;
}

export const dpaEmailParagraphs = text => String(text ?? "").split(/\n\s*\n/)
  .filter(Boolean).map(paragraph => `<p>${escapeDpaEmail(paragraph).replace(/\n/g,"<br>")}</p>`).join("");

export function renderDpaAccessEmail(kind, context) {
  const firstName = context.firstName || "Homebuyer";
  const codeHtml = `<p style="font-size:28px;font-weight:800;letter-spacing:0.12em">${escapeDpaEmail(context.code)}</p>`;
  const versions = {
    prephub: {
      title: firstName + ", return to your PREPHUB.",
      bodyHtml: "<p>Use the secure button below to continue your homebuyer preparation. This link can only be used once.</p><p>If you did not request this link, you can ignore this email.</p>",
      actions: [{label:"Log in to my homebuyer PREPHUB",url:context.accessUrl}]
    },
    application: {
      title: "Your DPA Help Center application code",
      bodyHtml: (context.code ? "<p>Enter this one-time code on the application page.</p>" + codeHtml + "<p>Or tap the button to open your application.</p>" : "<p>Use this one-time link to start or resume your DPA Help Center application.</p>") + "<p>If you did not request this, you can ignore this email.</p>",
      actions: [{label:"Continue my application",url:context.accessUrl}]
    },
    "application-code": {
      title: "Your DPA Help Center application sign-in code",
      bodyHtml: "<p>Enter this one-time code on the DPA Help Center application page.</p>" + codeHtml + "<p>If you did not request this code, you can ignore this email.</p>"
    },
    "password-reset": {
      title: "Create a new password.",
      bodyHtml: "<p>Tap the button to create your new PREPHUB password. Then you’re right back in.</p><p>The link works once. If you didn’t ask for this, you can ignore this email and your password stays the same.</p>",
      actions: [{label:"Create my new password",url:context.accessUrl}]
    },
    "workbook-code": {
      title: "Your PREPHUB sign-in code",
      bodyHtml: codeHtml + "<p>Copy the code, tap the button, and paste it in.</p><p>Use it only in PREPHUB. Do not share it with anyone.</p>",
      actions: context.accessUrl ? [{label:"Enter my code",url:context.accessUrl}] : []
    }
  };
  const copy = versions[kind];
  if (!copy) throw new Error("Unknown DPA access email");
  return renderDpaEmail({...context,...copy,eyebrow:"SECURE ACCESS"});
}

export function renderDpaAuditEmail(kind,{ firstName, subject, message, contactUrl, preparationUrl, applicationUrl, ...publisher }) {
  const consent = kind === "consent";
  return renderDpaEmail({
    ...publisher,title:subject,eyebrow:consent ? "CALL PREFERENCE" : "YOUR NEXT STEP",
    bodyHtml: `<p>Hi ${escapeDpaEmail(firstName || "there")},</p>` + (consent
      ? "<p>Would you like Daisy, my AI assistant, to call you about your PREPHUB plan? Use the link below to review the disclosure and confirm YES if you want a call. It’s optional.</p>"
      : dpaEmailParagraphs(message)) + `<p>${SPECIALIST_LINES}</p>`,
    actions: consent ? [{label:"Review and confirm my call preference",url:contactUrl}]
      : [{label:"Open PREPHUB",url:preparationUrl},{label:"Open your application",url:applicationUrl}]
  });
}
