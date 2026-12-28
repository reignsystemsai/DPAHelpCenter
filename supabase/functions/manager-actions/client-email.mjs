// A one-off email the owner wrote to one client. Blank lines split it into blocks: "1. " blocks become a spaced list,
// and a block that starts with a curly quote gets a red line beside it.
const safe = value => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const lines = value => safe(value).replace(/\n/g, '<br>');
export function clientEmailHtml(text) {
  const parts = [];
  let items = [];
  const close = () => { if (items.length) parts.push('<ol style="margin:0 0 28px;padding-left:34px">' + items.join('') + '</ol>'); items = []; };
  for (const block of text.trim().split(/\n\s*\n/)) {
    const item = /^\d+\. ([\s\S]+)$/.exec(block);
    if (item) { items.push('<li style="margin:0 0 26px;padding-left:8px">' + lines(item[1]) + '</li>'); continue; }
    close();
    parts.push('<p style="margin:0 0 20px' + (block.startsWith('“') ? ';border-left:3px solid #D22630;padding-left:16px;font-weight:600' : '') + '">' + lines(block) + '</p>');
  }
  close();
  return '<div style="max-width:640px;color:#021124;font:17px/1.6 Inter,Arial,sans-serif">' + parts.join('') + '</div>';
}
