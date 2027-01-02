// Puts the months on the DPA page, and keeps every move.
import { months } from './months.mjs?v=1';
import { tank } from './months-model.mjs?v=1';
const root = document.createElement('div'); root.className = 'mt'; document.getElementById('monthPanel').append(root);
const rpc = async (n, a) => { const { data, error } = await supabaseClient.rpc(n, a); if (error) throw Error('That didn’t save. Try again.'); return data; };
// A step move waits 10 seconds before it is saved, because Under Contract can start a client's texts and calls. Undo inside that time means nothing ever went out.
const WAIT = 10000, held = new Map(); window.mbHeld = id => held.get(id)?.to;
addEventListener('beforeunload', e => { if (held.size) e.preventDefault(); });
const show = (x, to) => { x.stg = to; departmentLeads.filter(b => x.ids.includes(b.dbId)).forEach(b => { b.stage = to; }); window.mbRework(); };
const stage = async (x, to) => {
  const was = held.get(x.id), from = was ? was.from : x.stg || 'New Leads'; clearTimeout(was?.timer); held.delete(x.id); show(x, to);
  if (from === to) return;
  held.set(x.id, { from, to, timer: setTimeout(async () => { const b = departmentLeads.find(q => q.dbId === x.id) || { dbId: x.id }; try { await updateLeadOperation(b, { pipeline_stage: to }); held.delete(x.id); } catch { held.delete(x.id); show(x, from); view.set(window.mbPeople()); } }, WAIT) });
};
const view = months(root, { stage, open: x => window.openClientFile?.(x.id),
  mark: (id, month, act, row) => act === 'reset' ? rpc('manager_month_undo', { p_lead: id, p_marks: row || {} }) : rpc('manager_month_move', { p_lead: id, p_month: month, p_act: act, p_step: row }),
  more: ids => ids.every(id => buyers.some(b => b.dbId === id)) ? q => () => { buyers.filter(b => q.includes(b.dbId)).forEach(b => selectedBuyerIds.add(b.id)); renderKanban(); } : null });
let busy = false;
const load = async () => {
  const P = window.mbPeople?.(); if (!P?.length || busy) return; busy = true;
  try { const marks = await rpc('manager_months'); view.set(P, marks); const fresh = tank(P, marks).fresh(); if (fresh.length || load.day !== new Date().toDateString()) { await rpc('manager_month_keep', { p_rows: fresh }); load.day = new Date().toDateString(); fresh.forEach(f => { (marks[f.id] ||= {})[f.month] ||= { act: 'go', row: f.row }; }); } } catch (e) { console.warn('Months unavailable:', e.message); if (!load.day) root.replaceChildren(Object.assign(document.createElement('p'), { className: 'mt-none', textContent: 'The months didn’t load. Refresh to try again.' })); } finally { busy = false; }
};
addEventListener('mb-people', load); load();
document.getElementById('forecastToggle').addEventListener('click', () => view.set(window.mbPeople()));
new MutationObserver(() => view.move.paint()).observe(document.getElementById('kanbanBoard'), { childList: true });
