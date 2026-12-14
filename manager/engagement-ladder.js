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

  window.ManagerEngagementLadder = { load, render };
})();
