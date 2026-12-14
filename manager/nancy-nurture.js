(() => {
  const header = document.getElementById('trashOpen');
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'secondary';
  trigger.textContent = 'Nancy · Stuck leads';
  header.before(trigger);
  const dialog = document.createElement('dialog');
  dialog.className = 'call-history';
  dialog.innerHTML = `<header><h2>Stuck leads</h2><button type="button" aria-label="Close">×</button></header>
    <section style="padding:18px"><p role="status"></p><ul></ul></section>`;
  document.body.append(dialog);
  const status = dialog.querySelector('[role=status]');
  const list = dialog.querySelector('ul');
  const displayDate = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/New_York',
  });

  trigger.onclick = async () => {
    dialog.showModal();
    status.textContent = 'Checking for stuck leads…';
    list.replaceChildren();
    const { data, error } = await supabaseClient.rpc('manager_nancy_stuck_steps');
    if (error) { status.textContent = 'Nancy’s status is unavailable.'; return; }
    const leads = new Set(data.map(item => item.lead_id)).size;
    status.textContent = leads ? `${leads} stuck ${leads === 1 ? 'lead' : 'leads'}` : 'No stuck leads.';
    for (const item of data) {
      const row = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = `${item.name} · ${item.track === 'dpa' ? 'DPA' : 'PrepHub'}`;
      const detail = document.createElement('div');
      detail.textContent = [item.reason, 'Due ' + displayDate.format(new Date(item.due_at)) + ' ET',
        item.delivery_status ? 'Delivery ' + item.delivery_status.replaceAll('_', ' ') : '',
      ].filter(Boolean).join(' · ');
      row.append(title, detail);
      list.append(row);
    }
  };
  dialog.querySelector('button').onclick = () => dialog.close();
})();
