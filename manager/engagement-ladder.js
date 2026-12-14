(() => {
  const labels = [
    'No milestone recorded',
    'Responded on Instagram / ManyChat',
    'Clicked the website link',
    'Completed the readiness form',
    'Working in PrepHub',
    'Started the 1003 application',
    'Completed the application',
    'Booked a live call with Doug',
    'Had a live call with Doug',
  ];

  const formatDate = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeZone: 'America/New_York',
  });

  async function load(db, leads) {
    const ids = leads.map(lead => lead.id);
    const batches = [];
    for (let i = 0; i < ids.length; i += 1000) {
      batches.push(db.rpc('manager_engagement_ladder', { p_lead_ids: ids.slice(i, i + 1000) }));
    }
    const responses = await Promise.all(batches);
    if (responses.some(response => response.error)) return null;
    return new Map(responses.flatMap(response => response.data.map(row => [row.lead_id, row])));
  }

  function render(record, unavailable, escape) {
    if (unavailable) return '<small class="engagement-ladder">Engagement level unavailable</small>';
    const level = record?.level ?? 0;
    const label = labels[level] || labels[0];
    const date = record?.reached_at ? formatDate.format(new Date(record.reached_at)) : '';
    return `<span class="engagement-ladder">
      <span title="${escape(label)}">${level ? `Level ${level}/8 · ${escape(date)}` : label}</span>
      <span class="engagement-ladder-track" role="meter" aria-label="Engagement ladder"
        aria-valuemin="0" aria-valuemax="8" aria-valuenow="${level}" aria-valuetext="${escape(label)}">
        <span style="--ladder-progress:${level * 12.5}%"></span>
      </span>
    </span>`;
  }

  function detail(record, unavailable, escape) {
    if (unavailable) return render(record, true, escape);
    const level = record?.level ?? 0;
    const date = record?.reached_at ? formatDate.format(new Date(record.reached_at)) : '';
    return `<section class="engagement-ladder-detail" aria-label="Engagement ladder">
      <h3>Engagement ladder</h3>
      <div class="engagement-ladder-current">
        <strong>${escape(labels[level])}</strong>${render(record, false, escape)}
      </div>
      <ol class="engagement-ladder-steps">${labels.slice(1).map((label, index) => {
        const number = index + 1;
        const current = level === number;
        return `<li${current ? ' aria-current="step"' : ''}>
          <span class="engagement-ladder-step" aria-hidden="true">${number}</span>
          <span>${escape(label)}</span>
          ${current && date ? `<time datetime="${escape(record.reached_at)}">${escape(date)}</time>` : ''}
        </li>`;
      }).join('')}</ol>
    </section>`;
  }

  async function refreshCounts(db) {
    const panel = document.querySelector('[data-engagement-ladder-counts]');
    if (!panel) return;
    const { data, error } = await db.rpc('manager_engagement_ladder_counts');
    const body = panel.querySelector('tbody');
    const status = panel.querySelector('[data-ladder-count-status]');
    if (error || data?.length !== labels.length) {
      body.replaceChildren();
      status.textContent = 'Engagement level counts are unavailable.';
      return;
    }
    const counts = new Map(data.map(row => [row.level, Number(row.lead_count)]));
    const peak = Math.max(1, ...counts.values());
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    const unrecorded = counts.get(0);
    status.textContent = `${total} active leads · One count per lead${unrecorded ? ` · ${unrecorded} without a recorded milestone` : ''}`;
    body.replaceChildren(...labels.slice(1).map((label, index) => {
      const level = index + 1;
      const count = counts.get(level);
      const row = document.createElement('tr');
      row.insertCell().textContent = level;
      row.insertCell().textContent = label;
      const totalCell = row.insertCell();
      const figure = document.createElement('strong');
      const bar = document.createElement('span');
      figure.textContent = count;
      bar.className = 'engagement-ladder-count-bar';
      bar.style.setProperty('--ladder-count', `${count / peak * 100}%`);
      bar.setAttribute('aria-hidden', 'true');
      totalCell.append(figure, bar);
      return row;
    }));
  }

  window.ManagerEngagementLadder = { load, render, detail, refreshCounts };
})();
