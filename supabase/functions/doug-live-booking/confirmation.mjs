const escapeHtml = value => String(value).replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function bookingConfirmation({ method, time, link }) {
  const type = method === 'video' ? 'DPA Live Room video call' : 'Phone call';
  const subject = 'Your call with Doug is confirmed';
  const text = `DPA Help Center\nBooking confirmed - ${type} with Doug\n${time}\nView your booking: ${link}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;background:#eff5ff;color:#152348;font:16px/1.55 Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eff5ff"><tr>
  <td align="center" style="padding:24px 14px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fff;border:1px solid #d8e3f6;border-radius:12px;overflow:hidden">
      <tr><td style="padding:22px 25px;background:#081f5c;color:#fff;border-top:4px solid #d22630">
        <p style="margin:0 0 9px;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">DPA Help Center</p>
        <h1 style="margin:0;color:#fff;font:700 31px/1.1 Georgia,serif">Booking confirmed</h1>
      </td></tr>
      <tr><td style="padding:25px">
        <p style="margin:0 0 13px">Your appointment with Doug is set.</p>
        <p style="margin:0 0 21px;padding:13px;background:#eff5ff;border-left:3px solid #081f5c">
          <strong>${escapeHtml(time)}</strong><br>${escapeHtml(type)}
        </p>
        <a href="${escapeHtml(link)}" style="display:inline-block;padding:11px 17px;border-radius:7px;background:#081f5c;color:#fff;font-weight:bold;text-decoration:none">View booking</a>
        <p style="margin:17px 0 0;color:#40557a;font-size:13px">Keep this email to reopen your booking details.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject, text, html };
}
