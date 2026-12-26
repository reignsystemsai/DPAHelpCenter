(() => {
  const $ = id => document.getElementById(id), token = location.hash.slice(1);
  const time = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  async function ask(answer) {
    $('yes').disabled = $('no').disabled = true;
    try {
      const response = await fetch('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-live-booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'call', token, answer }) });
      const c = await response.json();
      if (!response.ok || c.error) throw new Error(c.error || 'Please try again in a moment.');
      const take = c.ask === 'take', phone = String(c.phone || '').replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
      $('q').textContent = take ? 'Can you take this call?' : 'Did you talk?';
      $('n').textContent = c.name || 'Client'; $('p').textContent = phone; $('p').href = 'tel:' + c.phone; $('t').textContent = time.format(new Date(c.slot)) + ' ET'; $('d').hidden = false;
      $('y').hidden = (c.sent && (take || c.answer === true)) || !c.on;
      $('done').textContent = !c.on ? 'This call is no longer on the calendar.' : c.sent && c.answer !== true ? 'We sent them a link to pick a new time.' + (take ? '' : ' If you did talk, tap YES.')
        : c.answer === true ? (take ? 'You’re set. We’ll text you 15 minutes before.' : 'Great. This call is marked done.')
        : c.answer === false ? 'Got it. In about 2 minutes we’ll send them a link to pick a new time. Tapped by mistake? Tap YES.' : '';
      $('yes').disabled = c.answer === true; $('no').disabled = c.answer === false || c.sent;
    } catch (error) { if ($('d').hidden) $('q').textContent = error.message; else $('done').textContent = error.message; $('yes').disabled = $('no').disabled = false; }
  }
  $('yes').onclick = () => ask('yes'); $('no').onclick = () => ask('no');
  if (/^[a-f0-9]{48}$/.test(token)) ask(null); else $('q').textContent = 'Open the link from your text.';
})();
