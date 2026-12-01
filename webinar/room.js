(() => {
  const API = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/webinar-public";
  const params = new URLSearchParams(location.search);
  const id = params.get("id") || location.pathname.split("/webinar/")[1]?.replace(/\/$/, "") || "";
  const el = id => document.getElementById(id);
  const pretty = new Intl.DateTimeFormat(undefined, { weekday:"short", hour:"numeric", minute:"2-digit", timeZoneName:"short" });
  let token = new URLSearchParams(location.hash.slice(1)).get("room") || params.get("room") || "", webinar, room, watched = 0, openTimer, livePlayer;
  let lastMediaTime = null, lastWallTime = null;
  const settingsUrl = new URL(API);
  const source = params.get("utm_source") || (document.referrer ? new URL(document.referrer).hostname : "direct");
  function endpoint(action) {
    const url = new URL(settingsUrl);
    if (action) url.searchParams.set("action",action);
    return url;
  }
  async function request(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Webinar service unavailable.");
    return data;
  }
  const post = (url, data, keepalive = false, bearer = "") => request(url, {
    method:"POST",
    headers:{"Content-Type":"application/json", ...(bearer ? {Authorization:"Bearer "+bearer} : {})},
    body:JSON.stringify(data), keepalive
  });
  function prepHubSessionToken() {
    try {
      const session = JSON.parse(localStorage.getItem("dpa-prephub-auth-v2") || "null");
      return session?.expires_at > Date.now()/1000 ? session.access_token : "";
    } catch { return ""; }
  }
  function showLinks(settings) {
    for (const target of [el("webinarSocial"),el("webinarRoomSocial")]) {
      target.replaceChildren();
      for (const link of settings.social_links || []) {
        if (typeof link?.label !== "string" || typeof link?.url !== "string") continue;
        let url;
        try {url = new URL(link.url);} catch {continue;}
        if (url.protocol !== "https:" || url.username || url.password) continue;
        const domain = url.hostname.toLowerCase();
        if (webinar.on_demand && (domain === "instagram.com" || domain.endsWith(".instagram.com"))) continue;
        const anchor = document.createElement("a");
        anchor.href = url; anchor.textContent = link.label; anchor.target = "_blank"; anchor.rel = "noopener noreferrer";
        target.append(anchor," ");
      }
    }
    el("webinarDisclosure").textContent = settings.business_name + (settings.nmls ? " · NMLS #" + settings.nmls : "") + " · Equal Housing Opportunity";
  }
  function renderSessions() {
    const now = new Date();
    const first = new Date(now);
    first.setMinutes(webinar.start_minute,0,0);
    if (first > now) first.setTime(first.getTime()-3600000);
    const canJoin = webinar.late_join && now - first < webinar.duration_minutes*60000-5000;
    const next = first.getTime()+3600000;
    const options = [[next,"Next session"],[next+86400000,"Tomorrow"],[next+172800000,"In two days"]];
    if (canJoin) options.unshift([first.getTime(),"Join in progress"]);
    el("sessionChoice").replaceChildren(...options.map(([time,label]) => new Option(label+" · "+pretty.format(time),new Date(time).toISOString())));
    el("session").textContent = "Hourly sessions · " + webinar.duration_minutes + " minutes · Times shown in your time zone";
    el("phone").required = webinar.phone_required;
  }
  let watchId=crypto.randomUUID(), watchRequest=null, watchRecorded=false, watchEnded=false, watchRetryAt=0;
  function recordWatch(){
    if(watchRecorded||watchRequest||Date.now()<watchRetryAt)return;
    const sentId=watchId;
    watchRequest=post(endpoint("watch-session"),{webinar_id:webinar.id,watch_id:sentId,kind:"on_demand"},true)
      .then(()=>{if(sentId===watchId)watchRecorded=true;})
      .catch(()=>{watchRetryAt=Date.now()+3000;}).finally(()=>{watchRequest=null;});
  }
  function replayStarted(){
    if(!watchEnded)return;
    watchEnded=false;
    watchId=crypto.randomUUID();
    watchRecorded=false;
    watchRetryAt=0;
  }
  let instantPosition = 0;
  const shown = new Set();
  function reportInstant(ctaId) {
    if (!livePlayer || (watched < 1 && !ctaId)) return;
    const completed = livePlayer instanceof HTMLVideoElement && livePlayer.ended && watched >= livePlayer.duration - 1;
    const seconds = completed ? webinar.duration_seconds : Math.floor(watched);
    const progress = {seconds,cta_id:ctaId,position:Math.floor(instantPosition)};
    const report = token
      ? post(endpoint("instant-progress"),{token,...progress},true)
      : post(endpoint("recording-progress"),{webinar_id:webinar.id,watch_id:watchId,...progress},true,prepHubSessionToken());
    void report.catch(() => undefined);
  }
  function renderTimedButtons(position) {
    for (const item of webinar.timed_buttons || []) {
      if (!item || shown.has(item.id) || position < item.at || !item.label || !item.href) continue;
      let url;
      try { url = new URL(item.href, location.origin); } catch { continue; }
      if (url.protocol !== "https:" || url.username || url.password) continue;
      shown.add(item.id);
      const anchor = document.createElement("a");
      anchor.className = "cta show";
      anchor.href = url;
      anchor.textContent = item.label;
      anchor.rel = "noreferrer";
      anchor.addEventListener("click", () => reportInstant(item.id));
      el("timedButtons").append(anchor);
    }
  }
  function report(cta = false) {
    if (webinar?.on_demand) return reportInstant();
    if (!token || !livePlayer) return Promise.resolve();
    return post(endpoint("progress"),{token,seconds:Math.floor(watched),cta},true).catch(() => undefined);
  }
  function updateProgress(mediaTime) {
    const now = performance.now();
    if (!Number.isFinite(mediaTime)) return;
    if (lastMediaTime !== null) {
      const delta = mediaTime-lastMediaTime;
      const wall = (now-lastWallTime)/1000;
      if (wall <= 3 && delta > 0 && delta <= Math.max(1,wall*2.1)) watched += Math.min(delta,wall);
    }
    lastMediaTime = mediaTime;
    lastWallTime = now;
    if (webinar.on_demand) {
      instantPosition = mediaTime;
      renderTimedButtons(mediaTime);
      if(watched>=1)recordWatch();
      return;
    }
    if (mediaTime >= webinar.cta_minute*60 || watched >= webinar.cta_minute*60) el("cta").classList.add("show");
  }
  function script(url) {
    return new Promise((resolve,reject) => {
      const node = document.createElement("script");
      node.src=url; node.onload=resolve; node.onerror=reject; document.head.append(node);
    });
  }
  function showPlaybackError() { el("roomMessage").textContent = "The video could not start. Try reopening the room or using a supported browser."; }
  async function startOnDemand(video) {
    const sound = el("webinarSound");
    const updateSoundButton = () => { sound.hidden = !video.muted || video.paused; };
    video.addEventListener("volumechange", updateSoundButton);
    video.addEventListener("playing", () => {
      el("roomMessage").textContent = "";
      updateSoundButton();
    });
    video.addEventListener("pause", updateSoundButton);
    sound.addEventListener("click", () => {
      video.muted = false;
      updateSoundButton();
    });
    try {
      await video.play();
    } catch (error) {
      if (error.name !== "NotAllowedError") {
        showPlaybackError();
        return;
      }
      video.muted = true;
      try {
        await video.play();
      } catch (mutedError) {
        if (mutedError.name === "NotAllowedError") el("roomMessage").textContent = "Press play to watch now.";
        else showPlaybackError();
      }
    }
  }
  async function player(raw) {
    if (livePlayer) return;
    const url = new URL(raw);
    if (url.protocol !== "https:") throw new Error("Webinar video is unavailable.");
    const elapsed = !webinar.on_demand && Date.now()<room.end ? Math.max(0, Math.floor((Date.now()-room.start)/1000)) : 0;
    const frame = document.createElement("iframe");
    frame.title = webinar.title;
    frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    const host = url.hostname.replace(/^www\./,"");
    if (["youtube.com","youtu.be","m.youtube.com","youtube-nocookie.com"].includes(host)) {
      const videoId = host==="youtu.be" ? url.pathname.split("/")[1] : url.searchParams.get("v") || url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1];
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || "")) throw Error("Invalid YouTube video.");
      frame.src = "https://www.youtube.com/embed/"+videoId+"?enablejsapi=1&rel=0&start="+elapsed+"&origin="+encodeURIComponent(location.origin);
      el("video").replaceChildren(frame); livePlayer = frame;
      const ready = window.YT?.Player ? Promise.resolve() : new Promise((resolve,reject) => {
        window.onYouTubeIframeAPIReady = resolve;
        script("https://www.youtube.com/iframe_api").catch(reject);
      });
      await ready;
      const yt = new window.YT.Player(frame,{events:{
        onError:showPlaybackError,
        onStateChange:event=>{if(webinar.on_demand&&event.data===0){reportInstant();watchEnded=true;watched=0;lastMediaTime=null;}
          if(webinar.on_demand&&event.data===2)reportInstant();
          if(webinar.on_demand&&event.data===1)replayStarted();}
      }});
      setInterval(() => {if (yt.getPlayerState?.()===1) updateProgress(yt.getCurrentTime());},500);
    } else if (["vimeo.com","player.vimeo.com"].includes(host)) {
      const match = url.pathname.match(/^\/(?:video\/)?(\d+)(?:\/([a-zA-Z\d]+))?\/?$/);
      if (!match) throw Error("Invalid Vimeo video.");
      const embed = new URL("https://player.vimeo.com/video/"+match[1]);
      const hash = url.searchParams.get("h") || match[2];
      if (hash) embed.searchParams.set("h",hash);
      frame.src = embed;
      el("video").replaceChildren(frame); livePlayer = frame;
      if (!window.Vimeo?.Player) await script("https://player.vimeo.com/api/player.js");
      const vimeo = new window.Vimeo.Player(frame);
      vimeo.on("play", () => {lastMediaTime=null;if(webinar.on_demand)replayStarted();});
      if(webinar.on_demand){
        vimeo.on("ended",()=>{reportInstant();watchEnded=true;watched=0;lastMediaTime=null;});
        vimeo.on("pause",()=>reportInstant());
      }
      vimeo.on("timeupdate",event => updateProgress(event.seconds));
      if (elapsed) await vimeo.setCurrentTime(elapsed).catch(() => undefined);
    } else {
      const video = document.createElement("video");
      video.controls = true; video.playsInline = true; video.src = raw;
      video.addEventListener("loadedmetadata",() => {if (elapsed < video.duration) video.currentTime=elapsed;},{once:true});
      video.addEventListener("seeking",() => {lastMediaTime=null;});
      video.addEventListener("timeupdate",() => {
        if (webinar.on_demand) {
          watched = 0;
          for (let i=0;i<video.played.length;i++) watched += video.played.end(i)-video.played.start(i);
          if(!video.paused&&!video.seeking&&watched>=1)recordWatch();
          instantPosition = video.currentTime;
          renderTimedButtons(instantPosition);
        } else if (!video.paused) updateProgress(video.currentTime);
      });
      if (webinar.on_demand) {
        video.addEventListener("playing",replayStarted);
        video.addEventListener("ended", () => { if(watched>=1)recordWatch(); watchEnded=true; renderTimedButtons(webinar.duration_seconds); reportInstant(); });
        video.addEventListener("pause", () => reportInstant());
      }
      video.addEventListener("error",showPlaybackError);
      el("video").replaceChildren(video); livePlayer = video;
      if (webinar.on_demand) void startOnDemand(video);
    }
    setInterval(() => {if (watched >= 1) report();},5000);
  }
  async function load() {
    const url = endpoint();
    if (id) url.searchParams.set("id",id);
    if (token) url.searchParams.set("room",token);
    const response = await request(url);
    webinar = response.webinar; room = response.room;
    document.title = webinar.title + " | DPA Help Center";
    if (!room && token) throw Error("This webinar room link is invalid.");
    showLinks(response.settings);
    el("title").textContent = el("roomTitle").textContent = webinar.title;
    window.PrepHubWebinarBrand?.apply(webinar.id, webinar.title, el("title"), el("roomTitle"));
    el("description").textContent = webinar.description;
    el("host").textContent = webinar.host_name;
    el("hostTitle").textContent = webinar.host_title;
    if (webinar.avatar_url) {
      const avatar = document.createElement("img"); avatar.src=webinar.avatar_url; avatar.alt="";
      el("avatar").replaceChildren(avatar);
    }
    el("loading").hidden=true;
    if (webinar.on_demand) {
      el("hero").hidden=true;
      el("registration").hidden=true;
      el("room").classList.add("open");
      el("roomMessage").textContent="Watch now";
      renderTimedButtons(0);
      player(webinar.video_url).catch(showPlaybackError);
      return;
    }
    el("hero").hidden=false;
    renderSessions();
    if (!room) return;
    watched = Math.max(watched,room.watched_seconds);
    el("registration").hidden=true;
    el("room").classList.add("open");
    el("cta").textContent=webinar.cta_text || "LOG IN TO PREPHUB";
    el("cta").href="/prephub";
    if (room.expired) el("roomMessage").textContent = "The replay window has ended.";
    else if (!webinar.video_url) {
      el("roomMessage").textContent = "Your room opens " + pretty.format(room.start) + ". Keep this page open or use the link in your email.";
      clearTimeout(openTimer);
      openTimer = setTimeout(() => load().catch(error => {el("roomMessage").textContent=error.message;}),Math.max(500,room.start-Date.now()+500));
    } else {
      el("roomMessage").textContent = Date.now()<room.end ? "Your hourly session is open." : "Your replay is available now.";
      player(webinar.video_url).catch(showPlaybackError);
      if (watched >= webinar.cta_minute*60) el("cta").classList.add("show");
    }
  }
  el("cta").addEventListener("click",() => {report(true);});
  window.addEventListener("pagehide",() => {if (watched >= 1) report();});
  el("registration").addEventListener("submit",async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled=true;
    el("status").textContent="Reserving your seat…";
    try {
      const session = new Date(el("sessionChoice").value);
      const tracking=Object.fromEntries(["utm_source","utm_medium","utm_campaign","utm_term","utm_content"].map(key => [key,params.get(key)]));
      const entry = await post(endpoint(), {webinar_id:webinar.id,first_name:el("firstName").value,email:el("email").value,
        phone:el("phone").value,session_at:session.toISOString(),local_offset_minutes:session.getTimezoneOffset(),source,tracking});
      if (!entry.room) {el("status").textContent="If you already registered, use the room link in your confirmation email.";return;}
      token=entry.room;
      const roomUrl=new URL(location.href);roomUrl.search="";roomUrl.searchParams.set("room",token);
      history.replaceState(null,"",roomUrl);
      el("status").textContent="You’re registered.";
      await load();
      el("room").scrollIntoView({behavior:"smooth"});
    } catch (error) {el("status").textContent=error.message;renderSessions();}
    finally {button.disabled=false;}
  });
  load().catch(error => {el("loading").textContent=error.message;});
})();
