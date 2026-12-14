(() => {
  const trigger = document.getElementById('dailyLeadReport');
  const dialog = document.createElement('dialog');
  dialog.className = 'premium-panel';
  dialog.setAttribute('aria-labelledby', 'daily-lead-title');
  dialog.innerHTML = `<header class="premium-panel-header"><div>
      <p class="premium-kicker">PrepHub</p><h2 id="daily-lead-title">Daily lead report</h2>
    </div><button type="button" class="premium-close" aria-label="Close">×</button></header>
    <section class="premium-panel-body" aria-live="polite"></section>`;
  document.body.append(dialog);
  const content = dialog.querySelector('section');
  const labels = [
    'None recorded','Instagram response','Website link click','Readiness form complete',
    'Working in PrepHub','Application started','Application completed','Call booked','Call held',
  ];
  function text(tag, message, parent = content) {
    const element = document.createElement(tag);
    element.textContent = message;
    parent.append(element);
    return element;
  }
  function table(headers, rows) {
    const grid = document.createElement('table');
    const head = grid.createTHead().insertRow();
    for (const title of headers) text('th', title, head).scope = 'col';
    const body = grid.createTBody();
    for (const row of rows) {
      const target = body.insertRow();
      for (const value of row) target.insertCell().textContent = value;
    }
    const wrapper = text('div', '');
    wrapper.className = 'premium-report-table';
    wrapper.append(grid);
  }
  function cards(records) {
    const list = text('ul', '');
    list.className = 'premium-card-list';
    for (const [title, message, meta] of records) {
      const card = text('li', '', list);
      card.className = 'premium-card';
      text('strong', title, card);
      if (message) text('p', message, card);
      if (meta) text('p', meta, card).className = 'premium-meta';
    }
  }
  function render(report) {
    content.replaceChildren();
    text('p', report.day + ' · Eastern time').className = 'premium-note';
    const tiles = text('div', '');
    tiles.className = 'premium-tiles';
    const tally = track => Object.values(track).reduce((total, value) => total + Number(value || 0), 0);
    for (const [label, value] of [
      ['PrepHub leads', tally(report.tracks.prephub)], ['DPA leads', tally(report.tracks.dpa)],
      ['Stuck leads', new Set(report.stuck.map(item => item.lead_id)).size],
      ['Calls recorded', report.calls.placed], ['Google leads', report.google.google_leads],
    ]) {
      const tile = text('div', '', tiles);
      tile.className = 'premium-tile';
      text('strong', value, tile);
      text('span', label, tile);
    }
    text('h3', 'Lead tracks and engagement');
    table(['Level','Milestone','DPA','PrepHub'], labels.map((label, index) =>
      [index, label, report.tracks.dpa[index], report.tracks.prephub[index]]));
    text('h3', 'Stuck leads').className = 'premium-section';
    if (report.stuck.length) {
      cards(report.stuck.map(item => [
        item.name + ' · ' + (item.track === 'dpa' ? 'DPA' : 'PrepHub'),
        item.step.replaceAll('_',' ') + ' · ' + item.reason,
        [item.delivery,item.dot_action].filter(Boolean).join(' · '),
      ]));
    } else text('p', 'No stuck leads recorded.');
    text('h3', 'Nancy and Dot activity').className = 'premium-section';
    const actions = [...report.activity.nancy.map(item => ({ agent: 'Nancy', action: item.status, ...item })),
      ...report.activity.dot.map(item => ({ agent: 'Dot', ...item }))];
    const names = new Map(report.stuck.map(item => [item.lead_id,item.name]));
    if (actions.length) {
      cards(actions.map(item => [
        item.agent + ' · ' + (names.get(item.lead_id) || item.lead_id),
        item.step.replaceAll('_',' '), item.detail || item.action || 'Queued',
      ]));
    } else text('p', 'No nurture actions recorded.');
    text('h3', 'Daisy calls').className = 'premium-section';
    text('p', `${report.calls.placed} calls recorded. Transcript audit ${report.daisy.status}.`);
    if (report.daisy.scores?.length) {
      table(['Call','Score','Stayed on script','Notes'],report.daisy.scores.map(call => [
        call.id,call.score+'/10',call.on_script === null ? 'Script version unavailable' : call.on_script ? 'Yes' : 'No',call.note,
      ]));
      if (report.daisy.top_script_fixes?.length) {
        text('h4','Top script fixes');
        const list = document.createElement('ul');
        for (const fix of report.daisy.top_script_fixes) text('li',fix,list);
        content.append(list);
      }
    }
    text('h3', 'Google Ads').className = 'premium-section';
    const google = report.google;
    const spend = google.spend == null ? 'Spend unavailable' : `${google.currency} ${Number(google.spend).toFixed(2)} spent`;
    text('p', `${spend} · ${google.clicks == null ? 'clicks unavailable' : google.clicks + ' clicks'} · ${google.google_leads} Google leads`);
  }
  async function open() {
    if (!managerSession || dialog.open) return;
    dialog.showModal();
    content.textContent = 'Loading the latest daily report…';
    const { data, error } = await supabaseClient.rpc('manager_prephub_eod');
    if (error || !data) {
      content.textContent = error ? 'Daily report is unavailable.' : 'The first daily report is scheduled for 12:45 AM Eastern.';
      return;
    }
    render(data);
  }
  trigger.onclick = open;
  dialog.querySelector('button').onclick = () => dialog.close();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#prephub-eod') void open();
  });
  window.addEventListener('prephub-manager-authenticated', () => {
    if (location.hash === '#prephub-eod') void open();
  });
  if (location.hash === '#prephub-eod' && managerSession) void open();
})();
