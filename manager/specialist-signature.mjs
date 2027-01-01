// How every email is signed: the company, never one person. One place, so every email matches.
const PHONE = "(833) 302-8953", N = "#021124", F = "font-family:Inter,Arial,sans-serif";
const TITLE = "Your DPA Specialist", COMPANY = "Down Payment Assistance Help Center";
// The company behind every email, at the bottom: the brokerage and its licenses, never one person's number.
export const COMPANY_LEGAL = "The Down Payment Assistance Help Center LLC";
export const COMPANY_LICENSE = "Company NMLS #2927423 · Florida Mortgage Broker License MBR8865 · Equal Housing Opportunity";
export const SPECIALIST_FROM = "DPA Help Center <ready@mail.dpahelpcenter.com>";
export const SPECIALIST_TEXT = `${TITLE}\n${COMPANY}\nCall ${PHONE}`;
export const SPECIALIST_LINES = `<strong>${TITLE}</strong><br>${COMPANY}<br>Call <a href="tel:+18333028953" style="color:${N};text-decoration:none">${PHONE}</a>`;
// For emails with no logo at the top.
export const SPECIALIST_CARD = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px"><tr>
<td style="padding-right:16px;vertical-align:middle"><img src="https://www.dpahelpcenter.com/assets/logo/dpa-help-center-email.png" width="112" height="68" alt="DPA Help Center" style="display:block;width:112px;height:68px;border:0"></td>
<td style="vertical-align:middle;${F};font-size:15px;line-height:1.45;color:${N}">${SPECIALIST_LINES}</td></tr></table>`;

// Gmail on iPhone flips white words to dark in dark mode. lit() flips them back; no other mail app reads it. The email's body needs class="body".
export const LIT_STYLE = "<style>u + .body .lit{display:inline-block;background:#000;mix-blend-mode:screen}u + .body .ink{display:inline-block;background:#000;mix-blend-mode:difference}</style>";
export const lit = html => `<span class="lit"><span class="ink">${html}</span></span>`;
