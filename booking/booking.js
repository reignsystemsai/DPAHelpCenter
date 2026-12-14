(() => {
  const project = 'https://fklchtsxahepzfzgcqdp.supabase.co';
  const key = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const identity = location.hash.slice(1);
  const host = identity.startsWith('host=');
  const status = document.getElementById('status');
  const heading = document.getElementById('booking-heading');
  const form = document.getElementById('schedule');
  const controls = document.getElementById('room');
  const join = document.getElementById('join');
  const leave = document.getElementById('leave');
  const participants = document.getElementById('participants');
  const formatter = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full', timeStyle: 'short', timeZone: 'America/New_York',
  });
  let liveRoom;

  async function request(action, args = {}) {
    const headers = { apikey: key, 'Content-Type': 'application/json' };
    if (host) {
      const client = window.supabase.createClient(project, key);
      const { data } = await client.auth.getSession();
      if (!data.session) throw new Error('Sign in to the Manager, then reopen this call.');
      headers.Authorization = 'Bearer ' + data.session.access_token;
    }

    const response = await fetch(project + '/functions/v1/doug-live-booking', {
      method: 'POST', headers,
      body: JSON.stringify({ action, ...(host ? { booking: identity.slice(5) } : { token: identity }), ...args }),
    });
    const result = await response.json();
    if (!response.ok || result.error) throw new Error(result.error || 'Booking is temporarily unavailable.');
    return result;
  }

  function render(data) {
    form.hidden = true;
    status.classList.toggle('booking-confirmed', Boolean(data.booking));
    if (data.booking) {
      const { method, slot, completed } = data.booking;
      heading.textContent = completed ? 'Appointment complete' : 'Booking confirmed';
      status.textContent = completed ? 'Your call with Doug is complete.'
        : `Your ${method === 'video' ? 'video call' : 'phone call'} is booked for ${formatter.format(new Date(slot))} ET.`;
      controls.hidden = completed || method !== 'video';
      return;
    }
    heading.textContent = 'Choose your appointment';
    const slots = data.slots || [];
    status.textContent = slots.length ? 'Choose a time to meet with Doug.' : 'No times are available yet. Please check back soon.';
    form.elements.slot.replaceChildren(...slots.map(slot => new Option(formatter.format(new Date(slot)) + ' ET', slot)));
    form.hidden = !slots.length;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      render(await request('book', { slot: form.elements.slot.value, method: form.elements.method.value }));
    } catch (error) {
      try { render(await request('list')); } catch {}
      status.textContent = error.message;
    } finally { button.disabled = false; }
  });

  join.addEventListener('click', async () => {
    join.disabled = true;
    try {
      const credentials = await request(host ? 'host' : 'join');
      const { Room, RoomEvent } = window.LivekitClient;
      liveRoom = new Room();
      liveRoom.on(RoomEvent.TrackSubscribed, track => participants.append(track.attach()));
      liveRoom.on(RoomEvent.TrackUnsubscribed, track => track.detach().forEach(element => element.remove()));
      liveRoom.on(RoomEvent.Disconnected, () => {
        participants.replaceChildren();
        join.hidden = false;
        leave.hidden = true;
      });
      await liveRoom.connect(credentials.url, credentials.token, { autoSubscribe: true });
      await liveRoom.startAudio();
      await liveRoom.localParticipant.enableCameraAndMicrophone();
      status.textContent = 'Connected to the DPA Live Room.';
      join.hidden = true;
      leave.hidden = false;
    } catch (error) {
      await liveRoom?.disconnect().catch(() => {});
      status.textContent = error.message;
    } finally { join.disabled = false; }
  });
  leave.addEventListener('click', async () => {
    await liveRoom?.disconnect();
    status.textContent = 'You left the call.';
  });

  if (host) {
    heading.textContent = 'DPA Live Room';
    status.textContent = 'Join your scheduled video call.';
    controls.hidden = false;
  } else {
    request('list').then(render).catch(error => { status.textContent = error.message; });
  }
})();
