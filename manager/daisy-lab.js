(() => {
  'use strict';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'secondary';
  trigger.textContent = 'Daisy Test Lab';
  document.querySelector('#askDaisy').before(trigger);
  const dialog = document.createElement('dialog');
  dialog.className = 'call-history daisy-practice';
  dialog.setAttribute('aria-labelledby', 'daisyLabTitle');
  dialog.innerHTML = `<header><div><h2 id="daisyLabTitle">Daisy Test Lab</h2>
    <small>Synthetic, text-only scenarios</small></div>
    <button type="button" aria-label="Close Test Lab" data-close>×</button></header>
    <section style="padding:18px;display:grid;gap:12px">
      <div data-controls hidden>
        <button type="button" class="secondary" data-scope="scenario:A-01">Run one scenario</button>
        <button type="button" class="primary" data-scope="smoke">Run smoke set (34)</button>
        <button type="button" class="secondary" data-scope="full">Run full suite (340)</button>
        <button type="button" class="secondary" data-resume hidden>Resume run</button>
      </div>
      <p data-status role="status" style="margin:0"></p>
      <div data-results></div>
    </section>`;
  document.body.append(dialog);
  const q = (selector) => dialog.querySelector(selector);
  const status = q('[data-status]');
  const resume = q('[data-resume]');
  let current, working = false;

  async function api(operation, fields = {}) {
    const { data, error } = await supabaseClient.functions.invoke('daisy-practice', {
      body: { operation, ...fields },
    });
    if (!error && data?.ok) return data;
    let detail = data?.error;
    if (!detail && error?.context?.json) {
      try { detail = (await error.context.json()).error; } catch {}
    }
    throw Error(detail || 'Daisy Test Lab is unavailable.');
  }

  async function refresh(runId) {
    current = await api('lab_status', runId ? { run_id: runId } : {});
    const { run, counts, can_run: canRun } = current;
    q('[data-controls]').hidden = !canRun;
    resume.hidden = !run || !(counts.queued || counts.running);
    if (!run) {
      status.textContent = 'No Test Lab runs yet.';
      return;
    }
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const finished = (counts.awaiting_grade || 0) + (counts.completed || 0) + (counts.unknown || 0);
    status.textContent = `${run.scope} · ${finished}/${total} rehearsed · run ${run.id}`;
    if (counts.unknown) status.textContent += ` · ${counts.unknown} execution errors`;
    if (counts.awaiting_grade) status.textContent += ` · ${counts.awaiting_grade} awaiting grading`;
    if (current.preview) {
      const heading = document.createElement('h3');
      heading.textContent = current.preview.scenario_key;
      const lines = document.createElement('ol');
      for (const turn of current.preview.transcript || []) {
        const item = document.createElement('li');
        item.textContent = (turn.role === 'user' ? 'Caller: ' : 'Daisy: ') + turn.text;
        lines.append(item);
      }
      const error = document.createElement('p');
      error.textContent = current.preview.issue || '';
      q('[data-results]').replaceChildren(heading, lines, error);
    } else q('[data-results]').replaceChildren();
  }

  async function drive(scope) {
    if (working) return;
    working = true;
    for (const button of q('[data-controls]').querySelectorAll('button')) button.disabled = true;
    try {
      const runId = scope ? (await api('lab_start', { scope })).run_id : current.run.id;
      await refresh(runId);
      while (dialog.open && (current.counts.queued || current.counts.running)) {
        const requests = Math.min(2, Math.max(1, Math.ceil((current.counts.queued || 0) / 4)));
        const batches = await Promise.allSettled(Array.from({ length: requests }, () => api('lab_simulate', { run_id: runId })));
        await refresh(runId);
        const error = batches.find((batch) => batch.status === 'rejected');
        if (error) throw error.reason;
        if (batches.every((batch) => batch.value.claimed === 0)) {
          await new Promise((done) => setTimeout(done, 5000));
        }
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      working = false;
      for (const button of q('[data-controls]').querySelectorAll('button')) button.disabled = false;
    }
  }

  async function open() {
    if (!dialog.open) dialog.showModal();
    if (working) return;
    status.textContent = 'Loading Test Lab…';
    try { await refresh(); } catch (error) { status.textContent = error.message; }
  }

  trigger.onclick = () => void open();
  dialog.querySelectorAll('[data-scope]').forEach((button) => {
    button.onclick = () => void drive(button.dataset.scope);
  });
  resume.onclick = () => void drive();
  q('[data-close]').onclick = () => dialog.close();
  if (location.hash === '#daisy-test-lab') {
    const show = () => void open();
    if (managerSession) show();
    else window.addEventListener('prephub-manager-authenticated', show, { once: true });
  }
})();
