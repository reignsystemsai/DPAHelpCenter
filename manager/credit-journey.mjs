import { days, rows, channels, dayColumn, orderMessages, weeklyNudges,
  daisyFilter, mergeCreditCopy, sampleFields } from './credit-journey-model.mjs';

const icons = { email: '✉', text: '▤', call: '☎' };
const timeline = ['All', 'N', 'D', 'A', 'A2', 'B', 'C', 'C2'];
const anyDay = ['Q', 'S', 'O', 'R'];
const table = 'prephub_credit_journey_templates';

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function mountCreditJourney(root, client) {
  root.innerHTML = `
    <header class="cj-header">
      <div><nav class="cj-breadcrumb" aria-label="Breadcrumb">
        <button type="button" data-back>Marketing</button><span aria-hidden="true"> / </span>Credit
      </nav><h2>Credit Journey</h2></div>
      <span class="cj-wordmark">PREP<b>HUB</b></span>
    </header>
    <div class="cj-controls">
      <div class="cj-channels" role="group" aria-label="Channel filters"></div>
      <div class="cj-display">
        <label>Preview state
          <select data-state><option value="FL">Florida</option><option value="GA">Georgia</option>
            <option value="unknown">Unknown</option></select>
        </label>
        <button type="button" data-list aria-pressed="false">List view</button>
      </div>
    </div>
    <div class="cj-assistant">
      <form class="cj-ask">
        <label for="cj-question">Ask Daisy</label>
        <input id="cj-question" placeholder="Show me the calls" required autocomplete="off" maxlength="150">
        <button type="submit">Ask</button><button type="button" data-mic>Speak</button>
      </form>
      <p class="cj-response" role="status" hidden></p>
    </div>
    <details class="cj-assistant" data-video-library><summary>Video library</summary>
      <p data-video-status role="status"></p><div data-video-slots></div>
    </details>
    <details class="cj-assistant"><summary>Record a Credit Journey event</summary>
      <form class="cj-ask" data-event-form>
        <label>Lead email <input type="email" name="email" required></label>
        <label>Event <select name="kind">
          <option value="partner_contact">Partner contacted lead</option>
          <option value="plan_started">Paid plan started</option>
          <option value="going_well">Plan going well</option>
          <option value="not_started">Plan not started</option>
          <option value="outside_delay">Outside plan needs more time</option>
          <option value="analysis_question">Asked about free analysis</option>
          <option value="needs_person">Asked for a person</option>
          <option value="challenge_choice">Didn’t choose a plan</option>
          <option value="disputes_sent">Reported disputes sent</option>
          <option value="returned">Returned after being away</option>
        </select></label><button type="submit">Save event</button>
        <p data-event-status role="status"></p>
      </form>
    </details>
    <div class="cj-summary">
      <p class="cj-result" role="status">Loading Credit Journey…</p>
      <div class="cj-zoom" role="group" aria-label="Grid zoom">
        <button type="button" data-out aria-label="Zoom out">−</button>
        <output>100%</output><button type="button" data-in aria-label="Zoom in">+</button>
        <button type="button" data-fit>Fit all</button>
      </div>
    </div>
    <div class="cj-scroll" aria-label="Credit Journey messages" tabindex="0"><div class="cj-content"></div></div>
    <dialog class="cj-editor" aria-labelledby="cj-editor-title">
      <form><header><div><p class="cj-editor-meta"></p><h3 id="cj-editor-title"></h3></div>
        <button type="button" data-close>Close</button></header>
        <label>Label <input name="label" required></label>
        <label>Subject <input name="subject"></label>
        <label>Preview <input name="preview"></label>
        <label>Body <textarea name="body" rows="9" required></textarea></label>
        <fieldset data-no-video hidden><legend>No-video version</legend>
          <label>Subject <input name="no_video_subject"></label>
          <label>Preview <input name="no_video_preview"></label>
          <label>Body <textarea name="no_video_body" rows="6"></textarea></label>
        </fieldset>
        <p class="cj-fields">Merge fields <code>{{first_name}}</code>, <code>{{state_amount}}</code>,
          <code>{{chosen_plan}}</code>, <code>{{check_back_date}}</code>, <code>{{readiness_score}}</code></p>
        <label>Buttons <textarea name="buttons" rows="4" placeholder="One button per line, label | HTTPS URL or merge field"></textarea></label>
        <label>Call branches <textarea name="branches" rows="4" placeholder="One branch per line"></textarea></label>
        <label class="cj-count"><input type="checkbox" name="counted"> Counts as a nudge</label>
        <p class="cj-save-status" role="status"></p><button type="submit">Save template</button>
      </form>
    </dialog>`;

  const find = selector => root.querySelector(selector);
  const content = find('.cj-content');
  const scroll = find('.cj-scroll');
  const result = find('.cj-result');
  const response = find('.cj-response');
  const channelBar = find('.cj-channels');
  const listButton = find('[data-list]');
  const dialog = find('dialog');
  const editor = dialog.querySelector('form');
  let editing;
  let records = null;
  let filter = { channel: 'all' };
  let listMode = false;
  let zoom = 0.8;
  let previewState = 'FL';

  const channelButtons = new Map(Object.entries({ all: 'Everything', ...channels }).map(([key, label]) => {
    const button = node('button', label);
    button.dataset.channel = key;
    button.type = 'button';
    button.onclick = () => {
      filter = { channel: key };
      response.hidden = true;
      render();
    };
    channelBar.append(button);
    return [key, button];
  }));

  function edit(template) {
    editing = template;
    const fields = editor.elements;
    for (const key of ['label', 'subject', 'preview', 'body']) fields[key].value = template[key];
    fields.counted.checked = template.counted;
    find('[data-no-video]').hidden = !template.video_slot;
    fields.no_video_body.required = !!template.video_slot;
    for(const key of ['no_video_subject','no_video_preview','no_video_body'])fields[key].value=template[key]||'';
    fields.buttons.value = template.buttons.map(button => button.label + (button.url ? ' | ' + button.url : '')).join('\n');
    fields.branches.value = template.branches.join('\n');
    find('#cj-editor-title').textContent = template.label;
    find('.cj-editor-meta').textContent = `${template.day_label} · ${template.row_code} · ${template.channel.toUpperCase()}`;
    find('.cj-save-status').textContent = '';
    dialog.showModal();
  }

  function phone(template) {
    if (template.channel === 'note') return node('p', template.label, 'cj-note');
    const copy = text => mergeCreditCopy(text, sampleFields, template.state_variant || previewState, template.channel);
    const card = node('article', null, 'cj-phone');
    card.dataset.channel = template.channel;
    const top = node('div', null, 'cj-phone-top');
    const editButton = node('button', 'Edit', 'cj-edit');
    editButton.type = 'button';
    editButton.setAttribute('aria-label', 'Edit ' + template.label);
    editButton.onclick = () => edit(template);
    top.append(node('span', `${icons[template.channel]}  ${template.channel.toUpperCase()}`, 'cj-tag'), editButton);
    card.append(top, node('h4', template.label));
    if (!template.counted) {
      const reason = template.row_code === 'All' ? 'Welcome variant' : 'Event-triggered · not counted';
      card.append(node('small', reason, 'cj-instant'));
    }
    const screen = node('div', null, 'cj-screen');
    if (template.channel === 'call') screen.append(node('p', 'Daisy · DPA Help Center', 'cj-call-name'));
    if (template.subject) screen.append(node('strong', copy(template.no_video_subject || template.subject), 'cj-subject'));
    if (template.preview) screen.append(node('p', copy(template.no_video_preview || template.preview), 'cj-preview'));
    screen.append(node('p', copy(template.no_video_body || template.body), 'cj-message'));
    if (template.video_slot) {
      const withVideo = node('details', null, 'cj-branches');
      withVideo.append(node('summary', 'With-video version'), node('strong', copy(template.subject)), node('p', copy(template.preview), 'cj-preview'), node('p', copy(template.body), 'cj-message'));
      screen.append(withVideo);
    }
    for (const button of template.buttons) screen.append(node('span', copy(button.label), 'cj-cta'));
    if (template.branches.length) {
      const branches = node('details', null, 'cj-branches');
      branches.open = true;
      branches.append(node('summary', 'Call branches'));
      const items = node('ul');
      for (const branch of template.branches) items.append(node('li', copy(branch)));
      branches.append(items);
      screen.append(branches);
    }
    card.append(screen);
    return card;
  }

  function heading(row) {
    const header = node('div', null, 'cj-row-heading');
    header.append(node('strong', [row === 'All' || row === 'Handoff' ? '' : row, rows[row]].filter(Boolean).join(' · ')));
    if (timeline.includes(row) && row !== 'All') {
      const counts = weeklyNudges(records.filter(template => template.row_code === row));
      const peak = Math.max(0, ...Object.values(counts));
      const count = node('small', `${peak}/3 peak weekly nudges`);
      count.title = Object.entries(counts).map(([week, n]) => `${week}: ${n}`).join('\n');
      if (peak > 3) count.className = 'cj-over-cap';
      header.append(count);
    }
    return header;
  }

  function setZoom(next) {
    zoom = Math.min(1.8, Math.max(0.14, next));
    content.style.zoom = String(zoom);
    find('output').textContent = Math.round(zoom * 100) + '%';
  }

  function renderTimeline(visible) {
    const columns = filter.day ? [filter.day] : days;
    const grid = node('div', null, 'cj-grid');
    grid.style.gridTemplateColumns = `164px repeat(${columns.length}, 238px)`;
    grid.append(node('div', 'Scenario', 'cj-day'));
    for (const day of columns) {
      const label = { 'Day 0 +3h': 'Day 0 +3 hrs', '100%': '→ 100%' }[day] || day;
      grid.append(node('div', label, 'cj-day'));
    }
    for (const row of timeline) {
      const matches = visible.filter(template => template.row_code === row);
      if (!matches.length) continue;
      grid.append(heading(row));
      for (const day of columns) {
        const cell = node('div', null, 'cj-cell');
        for (const template of matches.filter(item => dayColumn(item.day_label) === day)) cell.append(phone(template));
        grid.append(cell);
      }
    }
    if (visible.some(template => timeline.includes(template.row_code))) content.append(grid);
    for (const [title, rowCodes] of [['Any day', anyDay], ['100% handoff', ['Handoff']]]) {
      const matches = visible.filter(template => rowCodes.includes(template.row_code));
      if (!matches.length) continue;
      const section = node('section', null, 'cj-extra');
      section.append(node('h3', title));
      for (const row of rowCodes) {
        const entries = matches.filter(template => template.row_code === row);
        if (!entries.length) continue;
        const strip = node('div', null, 'cj-strip');
        if (row !== 'Handoff') strip.append(heading(row));
        for (const template of entries) strip.append(phone(template));
        section.append(strip);
      }
      content.append(section);
    }
  }

  function renderList(visible) {
    const list = node('div', null, 'cj-list');
    for (const template of visible) {
      const entry = node('details');
      const heading = node('summary');
      const firstLine = template.subject || template.body.split('\n')[0];
      heading.append(node('small', `${template.day_label} · ${template.row_code}`),
        node('span', mergeCreditCopy(firstLine, sampleFields, template.state_variant || previewState, template.channel)));
      entry.append(heading, phone(template));
      list.append(entry);
    }
    content.append(list);
  }

  function render() {
    if (!records) return;
    const messages = records.filter(row => row.channel !== 'note');
    for (const [key, button] of channelButtons) {
      const label = key === 'all' ? 'Everything' : channels[key];
      const count = key === 'all' ? messages.length : messages.filter(row => row.channel === key).length;
      button.textContent = `${label} · ${count}`;
      button.setAttribute('aria-pressed', String(filter.channel === key && !filter.row && !filter.day));
    }
    const visible = records.filter(template => (filter.channel === 'all' || template.channel === filter.channel) &&
      (!filter.row || filter.row === template.row_code) && (!filter.day || dayColumn(template.day_label) === filter.day));
    const matches = visible.filter(template => template.channel !== 'note').length;
    const label = filter.channel === 'all' ? 'messages' : channels[filter.channel].toLowerCase();
    result.textContent = `${matches} ${matches === 1 ? label.slice(0, -1) : label}${filter.row ? ' · Row ' + filter.row : ''}${filter.day ? ' · ' + filter.day : ''}`;
    listButton.setAttribute('aria-pressed', String(listMode));
    listButton.textContent = listMode ? 'Grid view' : 'List view';
    find('.cj-zoom').hidden = listMode;
    content.replaceChildren();
    setZoom(zoom);
    if (listMode) {
      content.style.zoom = '';
      renderList(orderMessages(visible));
    } else {
      renderTimeline(visible);
    }
    scroll.scrollTo(0, 0);
  }

  function daisyStatus(text) {
    response.textContent = text;
    response.hidden = false;
  }

  function ask(text) {
    const command = daisyFilter(text);
    if (!command) {
      daisyStatus('Daisy · Try “show me the emails,” “show me row C,” or “show me Day 7.”');
      return;
    }
    if (!records) {
      daisyStatus('Daisy · The templates are still loading.');
      return;
    }
    filter = command;
    render();
    daisyStatus('Daisy · Showing ' + result.textContent + '.');
  }

  find('.cj-ask').onsubmit = event => {
    event.preventDefault();
    ask(find('#cj-question').value);
  };
  const mic = find('[data-mic]');
  mic.onclick = () => {
    if (!window.ManagerDaisy?.listenForFilter) {
      daisyStatus('Daisy · Voice input is unavailable. Type your request.');
      return;
    }
    mic.disabled = true;
    window.ManagerDaisy.listenForFilter(text => {
      find('#cj-question').value = text;
      ask(text);
    }, daisyStatus, () => { mic.disabled = false; });
  };

  listButton.onclick = () => { listMode = !listMode; render(); };
  find('[data-state]').onchange = event => { previewState = event.target.value; render(); };
  find('[data-close]').onclick = () => dialog.close();
  find('[data-out]').onclick = () => setZoom(zoom / 1.2);
  find('[data-in]').onclick = () => setZoom(zoom * 1.2);
  find('[data-fit]').onclick = () => {
    const grid = content.querySelector('.cj-grid');
    setZoom(grid ? scroll.clientWidth / (grid.offsetWidth + 8) : 1);
    scroll.scrollTo(0, 0);
  };
  scroll.addEventListener('wheel', event => {
    if (!event.ctrlKey || listMode) return;
    event.preventDefault();
    setZoom(zoom * Math.exp(-event.deltaY / 180));
  }, { passive: false });
  let pinch;
  const distance = touches => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  scroll.addEventListener('touchstart', event => {
    if (event.touches.length === 2 && !listMode) pinch = { distance: distance(event.touches), zoom };
  }, { passive: true });
  scroll.addEventListener('touchmove', event => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    setZoom(pinch.zoom * distance(event.touches) / pinch.distance);
  }, { passive: false });
  for (const type of ['touchend', 'touchcancel']) scroll.addEventListener(type, () => { pinch = null; });

  editor.onsubmit = async event => {
    event.preventDefault();
    const fields = editor.elements;
    const status = find('.cj-save-status');
    const buttons = fields.buttons.value.split('\n').filter(line => line.trim()).map(line => {
      const [label, ...url] = line.split('|');
      return { label: label.trim(), url: url.join('|').trim() };
    });
    if (buttons.some(button => !button.label || (button.url &&
      !/^(https:\/\/[^\s]+|\{\{(?:(?:plan|credit|application|booking)_url|credit_action:[a-z0-9-]+)\}\})$/.test(button.url)))) {
      status.textContent = 'Use a button label and an HTTPS URL or a destination merge field.';
      return;
    }
    const values = {
      label: fields.label.value.trim(), subject: fields.subject.value.trim(), preview: fields.preview.value.trim(),
      ...(editing.video_slot ? {
        no_video_subject:fields.no_video_subject.value.trim(),
        no_video_preview:fields.no_video_preview.value.trim(),
        no_video_body:fields.no_video_body.value.trim(),
      } : {}),
      body: fields.body.value.trim(), buttons, counted: fields.counted.checked,
      branches: fields.branches.value.split('\n').map(line => line.trim()).filter(Boolean),
    };
    if (!values.label || !values.body) { status.textContent = 'Enter a label and message body.'; return; }
    const current = editing;
    const submit = editor.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const { data, error } = await client.from(table).update(values)
        .eq('id', current.id).eq('revision', current.revision).select().maybeSingle();
      if (error) throw error;
      if (!data) {
        status.textContent = 'Saving requires owner access and the latest version of this template.';
        return;
      }
      records = records.map(row => row.id === data.id ? data : row);
      if (editing === current) dialog.close();
      render();
    } catch {
      status.textContent = 'The template could not be saved. Please try again.';
    } finally {
      submit.disabled = false;
    }
  };

  const videoLibrary=find('[data-video-library]');
  async function loadVideos() {
    const status=find('[data-video-status]');
    const slots=find('[data-video-slots]');
    status.textContent='Loading video slots…';
    try {
      const {data,error}=await client.from('prephub_autopilot_videos').select('slot,title,object_path')
        .like('slot','credit_journey_%').order('title');
      if(error)throw error;
      slots.replaceChildren();
      for(const slot of data){
        const form=node('form',null,'cj-ask');
        const label=node('label',slot.title+' · '+(slot.object_path?'With-video version active':'No-video version active'));
        const file=node('input');
        file.type='file';
        file.accept='video/mp4';
        const submit=node('button','Upload MP4');
        submit.type='submit';
        label.append(file);
        form.append(label,submit);
        form.onsubmit=async event=>{
          event.preventDefault();
          const video=file.files[0];
          if(!video||video.type!=='video/mp4'){status.textContent='Choose an MP4 file.';return;}
          submit.disabled=true;
          const path=slot.slot+'/'+crypto.randomUUID()+'.mp4';
          try{
            const upload=await client.storage.from('prephub-nurture-videos').upload(path,video,{contentType:'video/mp4',upsert:false});
            if(upload.error)throw upload.error;
            const saved=await client.from('prephub_autopilot_videos')
              .update({object_path:path,updated_at:new Date().toISOString()}).eq('slot',slot.slot).select('slot');
            if(saved.error||!saved.data?.length)throw saved.error||new Error('Video library owner access required');
            await loadVideos();
            status.textContent='Uploaded. New messages will use the with-video version.';
          }catch(error){
            status.textContent=error.message||'The video could not be uploaded.';
            submit.disabled=false;
          }
        };
        slots.append(form);
      }
      status.textContent='';
    }catch(error){status.textContent=error.message||'Video library unavailable.';}
  }
  videoLibrary.addEventListener('toggle',()=>{if(videoLibrary.open)void loadVideos();});

  find('[data-event-form]').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = find('[data-event-status]');
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      const {data,error} = await client.rpc('manager_credit_journey_event', {
        p_email: form.elements.email.value, p_kind: form.elements.kind.value, p_nonce: crypto.randomUUID(),
      });
      if (error || !data?.saved) throw error || new Error('Event could not be saved');
      status.textContent = 'Event saved.';
      form.reset();
    } catch (error) {
      status.textContent = error.message || 'Event could not be saved.';
    } finally {
      submit.disabled = false;
    }
  };

  find('[data-back]').onclick = () => {
    root.hidden = true;
    document.getElementById('marketingAttribution').hidden = false;
    document.getElementById('creditJourneyOpen').hidden = false;
    document.getElementById('creditJourneyOpen').focus();
  };

  return async () => {
    root.hidden = false;
    document.getElementById('creditJourneyOpen').hidden = true;
    document.getElementById('marketingAttribution').hidden = true;
    result.textContent = 'Loading Credit Journey…';
    try {
      const { data, error } = await client.from(table).select('*').order('position');
      if (error || !data?.length) throw error || new Error('No templates');
      records = data;
      render();
    } catch {
      records = null;
      content.replaceChildren();
      result.textContent = 'Credit Journey templates are unavailable.';
    }
  };
}

const root = document.getElementById('creditJourney');
if (root && typeof supabaseClient !== 'undefined') {
  document.getElementById('creditJourneyOpen').onclick = mountCreditJourney(root, supabaseClient);
}
