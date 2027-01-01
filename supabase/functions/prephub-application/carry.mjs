// What PREPHUB already knows, put into a new application so nobody types it twice. They check it and can change it.
const num = value => { const n = Number(String(value ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : 0; };
const rows = value => Array.isArray(value) ? value : [];
const text = (value, max = 80) => String(value ?? '').trim().slice(0, max);
const debtType = { card: 'Revolving', car: 'Installment', student: 'Installment', loan: 'Installment' };
const giver = { family: 'Relative', job: 'Employer', friend: 'Other', other: 'Other' };
export function carryOver(content) {
  const liabilities = rows(content?.prephub2?.debts).filter(d => text(d?.name) && !d.off).slice(0, 30).map(d => {
    const balance = num(d.owe) || num(d.bal), payment = num(d.pay);
    return { ...(debtType[d.k] ? { type: debtType[d.k] } : {}), creditor: text(d.name), ...(balance ? { balance: String(balance) } : {}), ...(payment ? { payment: String(payment) } : {}) };
  });
  const inputs = content?.credit_inputs || {}, saved = num(inputs.saved), assets = [];
  if (saved) assets.push({ type: 'SavingsAccount', value: String(saved) });
  for (const g of rows(inputs.gifts).slice(0, 10)) if (num(g?.amount)) assets.push({ type: 'GiftOfCash', value: String(num(g.amount)), ...(giver[g.from] ? { giver: giver[g.from] } : {}) });
  return { ...(assets.length ? { assets } : {}), ...(liabilities.length ? { liabilities } : {}) };
}
