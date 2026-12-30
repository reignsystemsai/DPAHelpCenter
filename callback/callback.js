const el = id => document.getElementById(id), code = new URLSearchParams(location.search).get('t') || '', minutes = /^[a-z0-9]{5,6}$/.test(code) ? parseInt(code, 36) : NaN;
if (minutes > 29e6 && minutes < 60e6) {
  const at = new Date(minutes * 60000), say = o => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o }).format(at), z = d => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
  el('when').textContent = say({ weekday: 'long', month: 'long', day: 'numeric' }) + ' at ' + say({ hour: 'numeric', minute: '2-digit' }).replace(':00', '') + ' Eastern';
  const file = 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call?t=' + code, google = new URL('https://calendar.google.com/calendar/render');
  google.search = new URLSearchParams({ action: 'TEMPLATE', text: 'Call with DPA Help Center', dates: z(at) + '/' + z(+at + 9e5), details: 'We’ll call you about your application. Questions? (833) 302-8953' });
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent); // each phone's own calendar comes first
  el('add').href = apple ? file : google.href; el('alt').href = apple ? google.href : file; el('alt').textContent = apple ? 'Use Google Calendar' : 'Use another calendar';
  if (+at > Date.now()) el('add').hidden = el('alt').hidden = false; else el('k').textContent = 'This call time has passed';
} else el('k').textContent = 'This link is not complete';
