// The last thing in every welcome email: one tap back into PREPHUB, any time.
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function addComeBack(mail, url, email) {
  if (!mail?.html || !/^https:\/\/www\.dpahelpcenter\.com\//.test(url || "")) return mail;
  const S = "font-family:Inter,Arial,sans-serif";
  const box = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:14px auto 0"><tr><td style="background:#021124;border-radius:6px;padding:26px 24px;text-align:center;${S};color:#ffffff">
 <div style="font:800 22px/1.25 Inter,Arial,sans-serif;color:#ffffff">Save this email. It&rsquo;s your way back in.</div>
 <div style="font:400 16px/1.5 Inter,Arial,sans-serif;color:#DCE5F5;margin:8px 0 18px">Left before you finished? Tap the button any time and pick up where you stopped.</div>
 <a href="${esc(url)}" style="display:inline-block;background:#D22630;color:#ffffff;text-decoration:none;font:800 16px/1 Inter,Arial,sans-serif;padding:17px 28px;border-radius:6px">Get back into my PREPHUB</a>
 <div style="font:400 14px/1.5 Inter,Arial,sans-serif;color:#DCE5F5;margin-top:18px">Or go to <a href="https://www.dpahelpcenter.com/prephub/" style="color:#ffffff;font-weight:700">dpahelpcenter.com/prephub</a><br>and sign in with <b style="color:#ffffff">${esc(email)}</b></div>
</td></tr></table>`;
  const end = mail.html.search(/<a [^>]*>Unsubscribe<\/a>/i), at = end < 0 ? mail.html.lastIndexOf("</body>") : Math.max(mail.html.lastIndexOf("<div", end), mail.html.lastIndexOf("<p ", end));
  return { ...mail, html: at < 0 ? mail.html + box : mail.html.slice(0, at) + box + mail.html.slice(at),
    ...(mail.text ? { text: mail.text + `\n\nSave this email. It’s your way back in.\nGet back into my PREPHUB: ${url}\nOr go to https://www.dpahelpcenter.com/prephub/ and sign in with ${email}` } : {}) };
}
