(() => {
  const trigger = document.getElementById('nancyStuckLeads');
  const dialog = document.createElement('dialog');
  dialog.className = 'premium-panel';
  dialog.setAttribute('aria-labelledby', 'nancy-stuck-title');
  dialog.innerHTML = `<header class="premium-panel-header"><div>
      <p class="premium-kicker">Nancy</p><h2 id="nancy-stuck-title">Stuck leads</h2>
    </div><button type="button" class="premium-close" aria-label="Close">×</button></header>
    <div class="premium-panel-body"><p class="premium-status" role="status"></p>
      <div class="premium-tiles" data-tiles></div><ul class="premium-card-list"></ul></div>`;
  document.body.append(dialog);
  const status = dialog.querySelector('[role=status]');
  const list = dialog.querySelector('ul');
  const tiles = dialog.querySelector('[data-tiles]');
  const displayDate = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/New_York',
  });

  function tile(label, value) {
    const card = document.createElement('div');
    card.className = 'premium-tile';
    const number = document.createElement('strong');
    const caption = document.createElement('span');
    number.textContent = value;
    caption.textContent = label;
    card.append(number, caption);
    return card;
  }

  trigger.onclick = async () => {
    dialog.showModal();
    status.textContent = 'Checking for stuck leads…';
    list.replaceChildren();
    tiles.replaceChildren();
    const { data, error } = await supabaseClient.rpc('manager_nancy_stuck_steps');
    if (error) { status.textContent = 'Nancy’s status is unavailable.'; return; }
    const unique = items => new Set(items.map(item => item.lead_id)).size;
    const leads = unique(data);
    status.textContent = leads ? '' : 'No stuck leads.';
    tiles.replaceChildren(tile('Stuck leads', leads), tile('Overdue steps', data.length),
      tile('PrepHub leads', unique(data.filter(item => item.track !== 'dpa'))),
      tile('DPA leads', unique(data.filter(item => item.track === 'dpa'))));
    for (const item of data) {
      const row = document.createElement('li');
      row.className = 'premium-card';
      const title = document.createElement('strong');
      title.textContent = `${item.name} · ${item.track === 'dpa' ? 'DPA' : 'PrepHub'}`;
      const detail = document.createElement('p');
      detail.textContent = item.reason;
      const meta = document.createElement('p');
      meta.className = 'premium-meta';
      meta.textContent = ['Due ' + displayDate.format(new Date(item.due_at)) + ' ET',
        item.delivery_status ? 'Delivery ' + item.delivery_status.replaceAll('_', ' ') : '',
      ].filter(Boolean).join(' · ');
      row.append(title, detail, meta);
      list.append(row);
    }
  };
  dialog.querySelector('button').onclick = () => dialog.close();
})();
