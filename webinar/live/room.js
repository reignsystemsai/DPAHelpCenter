(() => {
  const supabaseUrl = "https://fklchtsxahepzfzgcqdp.supabase.co";
  const publicKey = "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
  const params = new URLSearchParams(location.search);
  const webinarId = params.get("id");
  const fragment = new URLSearchParams(location.hash.slice(1));
  const invite = fragment.get("invite");
  const monthly = fragment.get("monthly");
  const personal = fragment.get("personal");
  const $ = (id) => document.getElementById(id);
  const kit = window.LivekitClient;
  const host = document.body.dataset.role === "host";
  const guest = host ? null : crypto.randomUUID();
  const nameKey=`live-webinar-name:${webinarId}`;
  let attendeeName="";
  if(!host){try{attendeeName=sessionStorage.getItem(nameKey)||""}catch{}}
  function setAttendeeName(name){
    attendeeName=name;
    try{sessionStorage.setItem(nameKey,name)}catch{}
  }



  const setStatus = (text) => { $("status").textContent = text; };
  function setState(name, label) {
    $("state").dataset.state = name;
    $("state").textContent = label;
  }
  async function request(action, options = {}) {
    const headers = { apikey: publicKey, "Content-Type": "application/json" };
    if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
    const { signal, session, payload = {} } = options;
    const response = await fetch(`${supabaseUrl}/functions/v1/webinar-live`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action, webinarId, session, payload, command:payload.command, ...(host ? {} : { invite, guest, name:attendeeName }) }),
      signal: signal || AbortSignal.timeout(12_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || "The Live Room is temporarily unavailable.");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function updatePreview() {
    const camera = $("preview").querySelector('[data-source="camera"]');
    const screen = $("preview").querySelector('[data-source="screen_share"]');
    camera?.classList.toggle("camera-small", !!screen);
    if(!host)$("preview").classList.toggle("attendee-camera-only",Boolean(camera&&!screen));
    const preview=$("preview"), fullView=$("full-view");
    const hasVideo=Boolean(preview.querySelector("video"));
    $("empty").hidden = hasVideo;
    if(!hasVideo&&(preview.classList.contains("expanded-view")||document.fullscreenElement===preview))closeFullView();
    fullView.hidden=!hasVideo;

  }

  const preview=$("preview"), fullView=$("full-view");
  function updateFullView(){
    const expanded=document.fullscreenElement===preview||preview.classList.contains("expanded-view");
    fullView.textContent=expanded?"Exit full view":"Full view";
    fullView.setAttribute("aria-pressed",String(expanded));
  }
  function closeFullView(){
    if(document.fullscreenElement===preview)void document.exitFullscreen().catch(()=>{});
    preview.classList.remove("expanded-view");
    document.body.classList.remove("full-view-open");
    updateFullView();
  }
  fullView.addEventListener("click",async()=>{
    if(fullView.getAttribute("aria-pressed")==="true"){closeFullView();return}
    if(preview.requestFullscreen){
      try{await preview.requestFullscreen();updateFullView();return}catch{}
    }
    preview.classList.add("expanded-view");
    document.body.classList.add("full-view-open");
    updateFullView();
  });
  document.addEventListener("fullscreenchange",updateFullView);
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&preview.classList.contains("expanded-view"))closeFullView()});

  async function openHost() {
    const supabase = window.supabase.createClient(supabaseUrl, publicKey);
    const hostRequest = async (action, session, payload) => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        $("sign-in").hidden = false;
        throw new Error("Sign in to open your private Live Room.");
      }
      return request(action, { session, payload, bearer: data.session.access_token });
    };

    const setup = await hostRequest("setup");
    $("title").textContent = setup.title;
    window.PrepHubWebinarBrand?.apply(webinarId, setup.title, $("title"));
    const attendeeLink = new URL("/webinar/live/", location.origin);
    attendeeLink.searchParams.set("id", webinarId);
    attendeeLink.hash = new URLSearchParams({ invite: setup.invite }).toString();
    $("attendee-link").value = attendeeLink.href;
    $("share").hidden = false;
    $("studio").hidden = false;
    $("media-tools").hidden = false;

    const captures = new Map();
    let published = new Map();
    let processor, processorTrack, imageUrl, clip, clipUrl;
    let interactionsTimer;
    let moving=false;
    const controls=window.createLiveWebinarControls({host:true,send:(action,payload)=>hostRequest(action,currentSession,payload)});

    const source = kit.Track.Source;
    const controlSources = {
      camera: [source.Camera],
      microphone: [source.Microphone],
      screen: [source.ScreenShare, source.ScreenShareAudio],
    };
    let room, currentSession, heartbeat;
    let live = false;
    let busy = false;
    let lostUpdates = 0;
    const media=navigator.mediaDevices;
    const deviceControls={camera:"videoinput",microphone:"audioinput"};
    async function listDevices() {
      const devices=await media?.enumerateDevices?.().catch(()=>[]) || [];
      for(const [id,kind] of Object.entries(deviceControls)){
        const select=$(`${id}-device`), previous=select.value;
        const inputs=devices.filter(device=>device.kind===kind&&device.deviceId&&device.deviceId!=="default");
        select.replaceChildren(new Option("System default",""),...inputs.map((device,index)=>
          new Option(device.label || `${id==="camera"?"Camera":"Microphone"} ${index+1}`,device.deviceId)));
        select.value=inputs.some(device=>device.deviceId===previous)?previous:"";
      }
    }
    void listDevices();
    media?.addEventListener("devicechange",listDevices);


    function render() {
      for (const [id, sources] of Object.entries(controlSources)) {
        const enabled = captures.has(sources[0]);
        $(id).setAttribute("aria-pressed", String(enabled));
        $(id).disabled = busy || (id === "screen" && !navigator.mediaDevices?.getDisplayMedia);
      }
      for(const id of Object.keys(deviceControls)){
        $(`${id}-device`).disabled=busy || captures.has(controlSources[id][0]);
      }
      $("go").hidden = live;
      $("go").disabled = busy || !setup.configured || captures.size === 0;
      $("end").hidden = !live;
      $("end").disabled = busy;
      $("panic").hidden = !live;
      $("panic").disabled = busy || moving;
      $("clip").disabled = !live || !!clip || captures.has(source.ScreenShare);
      $("stop-clip").hidden = !clip;
      $("background").disabled = !captures.has(source.Camera) || moving;
      $("background-image").hidden = $("background").value !== "replace";

      updatePreview();
      document.dispatchEvent(new Event("live-room"));
    }

    async function publish(mediaSource, track, target = room, entries = published) {
      const publication = await target.localParticipant.publishTrack(track, { source:mediaSource });
      if (!publication.track) throw Error(`Couldn’t publish ${mediaSource===source.Microphone?"the microphone":mediaSource}.`);
      entries.set(mediaSource,publication.track);
    }
    function removeCapture(mediaSource) {
      const track = captures.get(mediaSource);
      if (!track) return;
      captures.delete(mediaSource);
      $("preview").querySelector(`[data-source="${mediaSource}"]`)?.remove();
      const outbound=published.get(mediaSource);
      published.delete(mediaSource);
      if(room&&outbound)void room.localParticipant.unpublishTrack(outbound,true).catch(()=>{});
      if(mediaSource===source.Camera){
        const wrapper=processorTrack;
        processor=processorTrack=null;
        if(wrapper)void wrapper.stopProcessor().catch(()=>{}).finally(()=>wrapper.stop());
        if(imageUrl)URL.revokeObjectURL(imageUrl);
        imageUrl=null;
        $("background").value="off";
      }
      track.stop();
    }
    function storeCapture(mediaSource, track) {
      captures.set(mediaSource, track);
      track.addEventListener("ended", () => {
        if (captures.get(mediaSource) !== track) return;
        removeCapture(mediaSource);
        if (mediaSource === source.ScreenShare) removeCapture(source.ScreenShareAudio);
        render();
      }, { once: true });
      if (track.kind === "video") {
        const element = document.createElement("video");
        element.autoplay = true;
        element.muted = true;
        element.playsInline = true;
        element.dataset.source = mediaSource;
        element.srcObject = new MediaStream([track]);
        $("preview").append(element);
      }
    }

    // Slides go to viewers as their own picture, so the host can present from a phone or a computer.
    window.liveRoomSlides = {
      get on() { return captures.get(source.ScreenShare)?.slides === true; },
      get live() { return live; },
      async start(track) {
        stopClip();
        for (const item of [source.ScreenShare, source.ScreenShareAudio]) removeCapture(item);
        track.slides = true;
        track.contentHint = "detail";
        storeCapture(source.ScreenShare, track);
        render();
        if (live) await publish(source.ScreenShare, track);
      },
      stop() { if (this.on) { removeCapture(source.ScreenShare); render(); } },
    };

    async function stopBroadcast(message, closeForGuests = true) {
      clearInterval(heartbeat);
      clearTimeout(interactionsTimer);
      controls.render(null);
      $("microphone-status").textContent="";
      $("stage-monitor").replaceChildren();
      stopClip();
      const previousRoom = room;
      const previousSession = currentSession;
      room = null;
      currentSession = null;
      live = false;
      busy = false;
      for (const mediaSource of captures.keys()) removeCapture(mediaSource);
      setState("ready", "Private preview");
      setStatus(message);
      render();
      published.clear();
      if (previousRoom) void previousRoom.disconnect().catch(() => {});
      if (previousSession && closeForGuests) {
        try {
          await hostRequest("end", previousSession);
        } catch {
          if (!currentSession) setStatus("Broadcast stopped here. The attendee room will close automatically.");
        }
      }
    }

    function beginHeartbeat() {
      lostUpdates = 0;
      let sending = false;
      heartbeat = setInterval(async () => {
        if (sending || moving) return;
        sending = true;
        const session = currentSession;
        try {
          await hostRequest("heartbeat", session);
          if (session === currentSession) lostUpdates = 0;
        } catch (error) {
          if (session === currentSession && (error.status === 409 || ++lostUpdates >= 2)) {
            await stopBroadcast("Connection lost. Turn on your devices and start a new broadcast.");
          }
        } finally {
          sending = false;
        }
      }, 15_000);
    }

    for (const [id, sources] of Object.entries(controlSources)) {
      $(id).addEventListener("click", async () => {
        if (captures.has(sources[0])) {
          for (const mediaSource of sources) removeCapture(mediaSource);
          render();
          return;
        }
        busy = true;
        render();
        try {
          const deviceId=$(`${id}-device`)?.value;
          // Without a size, browsers hand back 640×480. "ideal" asks for full HD and still accepts less.
          const wanted={...(deviceId&&{deviceId:{exact:deviceId}}),...(id==="camera"&&{width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}})};
          const constraints=Object.keys(wanted).length?wanted:true;
          const stream = id === "screen"
            ? await media.getDisplayMedia({ video: true, audio: true })
            : await media.getUserMedia({ video: id === "camera" ? constraints : false, audio: id === "microphone" ? constraints : false });
          void listDevices();
          for (const track of stream.getTracks()) {
            storeCapture(sources[track.kind === "audio" && id === "screen" ? 1 : 0], track);
          }
          if (live) {
            for (const mediaSource of sources) {
              const track = captures.get(mediaSource);
              if (track) await publish(mediaSource,track);
            }
          }
          setStatus(live ? "Attendees can watch the broadcast." : setup.configured
            ? "Your preview is private. Choose Go live when you're ready."
            : "Private preview is available. Live streaming is awaiting its provider connection.");
        } catch (error) {
          for (const mediaSource of sources) removeCapture(mediaSource);
          setStatus(error.name === "NotAllowedError"
            ? "Browser permission was declined or the device picker was closed."
            : "That device could not be shared. Choose another camera or microphone and try again.");
        } finally {
          busy = false;
          render();
        }
      });
    }

    $("go").addEventListener("click", async () => {
      if (busy || live || !setup.configured || !captures.size) return;
      busy = true;
      render();
      setStatus("Connecting the broadcast…");
      try {
        const connection = await hostRequest("start");
        currentSession = connection.session;
        const nextRoom = new kit.Room();
        room = nextRoom;
        watchHostRoom(nextRoom);
        await nextRoom.connect(connection.url, connection.token);
        for (const [mediaSource, track] of captures) {
          await publish(mediaSource,mediaSource===source.Camera&&processorTrack?processorTrack:track,nextRoom);
        }
        await hostRequest("go-live", currentSession);
        live = true;
        setState("live", "Live");
        setStatus("Attendees can watch the broadcast.");
        beginHeartbeat();
        void refreshControls();
      } catch (error) {
        if (currentSession) await stopBroadcast(error.message);
        else setStatus(error.message);
      } finally {
        busy = false;
        render();
      }
    });
    let knownAttendeeNames=new Map();
    function currentAttendees(target){
      return Array.from(target.remoteParticipants.values(),person=>({
        identity:person.identity,name:knownAttendeeNames.get(person.identity)||person.name||"Attendee",
      }));
    }
    function refreshPresence(target){
      if(live&&room===target&&target.remoteParticipants)controls.setAttendees(currentAttendees(target));
    }
    async function refreshControls() {
      if(!live)return;
      const session=currentSession;
      try {
        const result=await hostRequest("host-status",session);
        if(live && session===currentSession){
          knownAttendeeNames=new Map(result.attendees.map(person=>[person.identity,person.name]));
          controls.render(result.activity,room?.remoteParticipants?currentAttendees(room):result.attendees);
          const label=result.microphone?"Microphone confirmed in the broadcast.":captures.has(source.Microphone)
            ?"Microphone selected. Waiting for LiveKit to confirm the track.":"Microphone off.";
          if($("microphone-status").textContent!==label)$("microphone-status").textContent=label;
        }
      }catch{}
      if(live)interactionsTimer=setTimeout(refreshControls,1000);
    }
    function watchHostRoom(target) {
      const attached=new Map();
      target.on(kit.RoomEvent.ParticipantConnected,()=>refreshPresence(target))
        .on(kit.RoomEvent.ParticipantDisconnected,()=>refreshPresence(target))
        .on(kit.RoomEvent.Reconnected,()=>refreshPresence(target));
      target.on(kit.RoomEvent.TrackSubscribed,track=>{
        if(room!==target)return;
        const element=track.attach();
        $("stage-monitor").append(element);
        attached.set(track,element);
      }).on(kit.RoomEvent.TrackUnsubscribed,track=>{
        attached.get(track)?.remove();
        track.detach();
        attached.delete(track);
      }).on(kit.RoomEvent.Disconnected,()=>{
        for(const [track,element] of attached){ element.remove();track.detach() }
        if(live&&!moving&&room===target)void stopBroadcast("The broadcast disconnected.");
      });
    }
    $("panic").addEventListener("click",async()=>{
      if(!live||moving)return;
      if(clip && !captures.has(source.Camera) && !captures.has(source.Microphone)){
        setStatus("Turn on your camera or microphone before moving the room.");
        return;
      }
      stopClip();
      moving=true;
      busy=true;
      render();
      setStatus("Preparing a replacement room…");
      const oldRoom=room, oldSession=currentSession;
      const nextRoom=new kit.Room();
      const nextPublished=new Map(), clones=[];
      try {
        const connection=await hostRequest("transfer-prepare",oldSession);
        watchHostRoom(nextRoom);
        await nextRoom.connect(connection.url,connection.token);
        for(const [mediaSource,track] of captures) {
          const input=published.get(mediaSource)?.mediaStreamTrack || track;
          if(input.readyState==="ended")continue;
          const copy=input.clone();
          clones.push(copy);
          await publish(mediaSource,copy,nextRoom,nextPublished);
        }
        await hostRequest("transfer-commit",oldSession,{target:connection.session});
        room=nextRoom;
        currentSession=connection.session;
        knownAttendeeNames=new Map();
        refreshPresence(nextRoom);
        published=nextPublished;
        void oldRoom.disconnect(false).catch(()=>{});
        setStatus("Attendees are reconnecting on the same link.");
      }catch(error){
        for(const track of clones)track.stop();
        void nextRoom.disconnect().catch(()=>{});
        setStatus(error.message);
        if(oldRoom.state==="disconnected")await stopBroadcast("The original connection was lost.");
      }finally{
        moving=false;
        busy=false;
        render();
      }
    });
    async function changeBackground() {
      const mode=$("background").value;
      const raw=captures.get(source.Camera);
      const file=$("background-image").files[0];
      if(!raw || (mode==="replace"&&!file) || moving)return;
      const status=$("media-status");
      try {
        if(!processor && mode==="off")return;
        const api=await import("https://cdn.jsdelivr.net/npm/@livekit/track-processors@0.8.3/+esm");
        if(!api.supportsBackgroundProcessors())throw Error("This browser doesn’t support camera backgrounds.");
        if(raw!==captures.get(source.Camera))return;
        if(!processor){
          const track=new kit.LocalVideoTrack(raw,undefined,true);
          const effect=api.BackgroundProcessor({mode:"disabled"});
          await track.setProcessor(effect);
          if(raw!==captures.get(source.Camera)){await track.stopProcessor();return}
          processorTrack=track;
          processor=effect;
          if(live){
            const previous=published.get(source.Camera);
            if(previous)await room.localParticipant.unpublishTrack(previous,false);
            await publish(source.Camera,track);
          }
          const preview=$("preview").querySelector('[data-source="camera"]');
          if(preview)track.attach(preview);
        }
        if(file && mode==="replace" && file.size>10_000_000)throw Error("Choose a background image under 10 MB.");
        const nextUrl=mode==="replace" ? URL.createObjectURL(file) : null;
        try {
          await processor.switchTo(mode==="blur"?{mode:"background-blur",blurRadius:12}
            :mode==="replace"?{mode:"virtual-background",imagePath:nextUrl}:{mode:"disabled"});
        }catch(error){if(nextUrl)URL.revokeObjectURL(nextUrl);throw error}
        if(imageUrl)URL.revokeObjectURL(imageUrl);
        imageUrl=nextUrl;
        status.textContent="";
      } catch (error) { status.textContent=error.message || "The camera background couldn’t be applied."; }
    }
    $("background").addEventListener("change",()=>{render();void changeBackground()});
    $("background-image").addEventListener("change",()=>void changeBackground());
    function stopClip() {
      if(!clip)return;
      const player=clip;
      clip=null;
      player.pause();
      for(const item of [source.ScreenShare,source.ScreenShareAudio])removeCapture(item);
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(clipUrl);
      clipUrl=null;
      player.remove();
      render();
    }
    $("stop-clip").addEventListener("click",stopClip);
    $("clip").addEventListener("change",async event=>{
      const file=event.target.files[0];
      event.target.value="";
      if(!file||!live||captures.has(source.ScreenShare)||clip)return;
      try{
        const video=document.createElement("video");
        const capture=video.captureStream || video.mozCaptureStream;
        if(!capture)throw Error("This browser can’t share video clips. Use screen sharing for this clip.");
        clip=video;clipUrl=URL.createObjectURL(file);
        video.src=clipUrl;
        video.playsInline=true;
        video.muted=true;
        video.hidden=true;
        document.body.append(video);
        video.addEventListener("ended",stopClip,{once:true});
        await video.play();
        const stream=capture.call(video);
        const tracks=stream.getTracks();
        if(!tracks.some(track=>track.kind==="video"))throw Error("This clip couldn’t be captured.");
        for(const track of tracks){
          const mediaSource=track.kind==="video"?source.ScreenShare:source.ScreenShareAudio;
          storeCapture(mediaSource,track);
          await publish(mediaSource,track);
        }
        $("media-status").textContent="The clip is playing for attendees.";
      }catch(error){
        stopClip();
        $("media-status").textContent=error.message;
      }
      render();
    });
    $("end").addEventListener("click", () => void stopBroadcast("Broadcast ended."));
    $("copy").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(attendeeLink.href);
        $("copy-status").textContent = "Attendee link copied.";
      } catch {
        $("attendee-link").select();
        $("copy-status").textContent = "Copy the selected link.";
      }
    });
    setState("ready", "Private preview");
    setStatus(setup.configured ? "Check your devices and copy the attendee link before going live."
      : "Private preview is available. Live streaming is awaiting its provider connection.");
    render();
  }

  async function openAttendee() {
    let room, session, connectedAt;
    let lastStatusAt = performance.now();
    let closed = false;
    let stageTracks=[];
    let entering=false;
    const stage={
      async accept(){
        if(!room||entering)return;
        entering=true;
        const target=room, stageSession=session;
        try{
          const stream=await navigator.mediaDevices.getUserMedia({video:true,audio:true});
          if(room!==target){for(const track of stream.getTracks())track.stop();return}
          stageTracks=stream.getTracks();
          const result=await request("stage-answer",{session:stageSession,payload:{accept:true}});
          if(room!==target){stage.sync(false);return}
          for(const track of stageTracks)await target.localParticipant.publishTrack(track,{source:track.kind==="audio"?kit.Track.Source.Microphone:kit.Track.Source.Camera});
          return result;
        }catch(error){
          stage.sync(false);
          await request("stage-answer",{session:stageSession,payload:{accept:false}}).catch(()=>{});
          throw error;
        }finally{entering=false}
      },
      async decline(){
        stage.sync(false);
        return request("stage-answer",{session,payload:{accept:false}});
      },
      sync(enabled){
        if(enabled)return;
        for(const track of stageTracks){
          if(room)void room.localParticipant.unpublishTrack(track,true).catch(()=>{});
          track.stop();
        }
        stageTracks=[];
      }
    };
    const controls=window.createLiveWebinarControls({host:false,stage,getName:()=>attendeeName,setName:setAttendeeName,onOfferClick:offerId=>recordLiveWatch({offerId}),send:(action,payload)=>request(action,{session,payload})});
    const elements = new Map();
    let watchId=crypto.randomUUID(), watchRequest=null, nextWatchPulse=0, inBroadcast=false;
    let mediaStartedAt=null, accumulatedWatchTime=0;
    function watchSeconds(){
      return Math.floor((accumulatedWatchTime+(mediaStartedAt===null?0:performance.now()-mediaStartedAt))/1000);
    }
    function recordLiveWatch({offerId,flush=false}={}){
      const priority=Boolean(offerId||flush);
      if(!session||(!elements.size&&!offerId)||(!priority&&(watchRequest||Date.now()<nextWatchPulse)))return;
      const sentId=watchId;
      const request=fetch(`${supabaseUrl}/functions/v1/webinar-live-activity`,{
        method:"POST",headers:{"Content-Type":"application/json"},keepalive:true,
        body:JSON.stringify({webinar_id:webinarId,watch_id:sentId,kind:"live",session,invite,
          personal:personal||undefined,seconds:watchSeconds(),offer_id:offerId}),
      }).then(response=>{
        if(!response.ok)throw Error("Unable to record live watch.");
        if(sentId===watchId)nextWatchPulse=Date.now()+15_000;
      }).catch(()=>{
        if(sentId===watchId)nextWatchPulse=Date.now()+3000;
      }).finally(()=>{if(watchRequest===request)watchRequest=null;});
      if(!priority)watchRequest=request;
    }
    function stopMediaClock(){
      if(mediaStartedAt===null)return;
      accumulatedWatchTime+=performance.now()-mediaStartedAt;
      mediaStartedAt=null;
    }

    function remove(track) {
      elements.get(track)?.remove();
      track.detach();
      elements.delete(track);
      if(!elements.size)stopMediaClock();
      updatePreview();
    }

    function disconnect() {
      stage.sync(false);
      stopMediaClock();
      const previousRoom = room;
      room = null;
      session = null;
      $("audio").hidden = true;
      $("audio-status").textContent="";
      for (const track of elements.keys()) remove(track);
      if (previousRoom) void previousRoom.disconnect().catch(() => {});
    }

    async function connect(expectedSession) {
      disconnect();
      const connection = await request("join");
      if (closed || connection.session !== expectedSession) return;
      $("audio").textContent="Tap to enable sound";
      const nextRoom = new kit.Room({ adaptiveStream: true });
      room = nextRoom;
      session = connection.session;
      nextRoom.on(kit.RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (room !== nextRoom) return;
        const element = track.attach();
        if(participant.identity.startsWith("viewer-"))element.classList.add("spotlight-video");
        else {
          element.dataset.source = publication.source;
          element.addEventListener("playing", () => window.DpaGoogleTracking?.event("webinar_play"), {once: true});
        }
        if(!elements.size)mediaStartedAt=performance.now();
        elements.set(track, element);
        if(track.kind==="audio")$("remote-audio").append(element);
        else $("preview").append(element);
        recordLiveWatch();
        updatePreview();
      });
      nextRoom.on(kit.RoomEvent.TrackUnsubscribed, remove);
      nextRoom.on(kit.RoomEvent.AudioPlaybackStatusChanged, () => {
        if(room===nextRoom && !nextRoom.canPlaybackAudio)$("audio").hidden=false;
      });
      nextRoom.on(kit.RoomEvent.Disconnected, () => {
        if (room === nextRoom) disconnect();
      });
      try {
        await nextRoom.connect(connection.url, connection.token);
        if(monthly){
          const tracking = new URL(supabaseUrl+"/functions/v1/prephub-live-sequence");
          tracking.search = new URLSearchParams({action:"joined",token:monthly,...(fragment.get("event")?{event:fragment.get("event")}:{})});
          const join = crypto.randomUUID();
          void fetch(tracking,{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({guest,session:connection.session,join}),keepalive:true}).catch(()=>{});
        }
        connectedAt = performance.now();
        $("audio").hidden = false;
      } catch (error) {
        disconnect();
        throw error;
      }
    }

    $("audio").addEventListener("click", async () => {
      if (!room) return;
      const current=room;
      try{
        await current.startAudio();
        if(room!==current)return;
        $("audio-status").textContent=current.canPlaybackAudio?"Sound enabled.":"Tap again to enable sound.";
        $("audio").textContent=current.canPlaybackAudio?"Enable sound again":"Tap to enable sound";
      }catch{
        if(room===current)$("audio-status").textContent="Sound is still blocked. Tap again to retry.";
      }
    });
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) {
        closed = true;
        recordLiveWatch({flush:true});
        disconnect();
      }
    });

    let recordingCheckAt=0;
    async function updateOfflineRecordingLink(){
      const link=$("offline-watch-link");
      if(!link||Date.now()<recordingCheckAt)return;
      recordingCheckAt=Date.now()+30_000;
      const api=new URL(`${supabaseUrl}/functions/v1/webinar-public`);
      api.searchParams.set("id",webinarId);
      try{
        const response=await fetch(api,{signal:AbortSignal.timeout(5000)});
        if(response.status===404){link.hidden=true;return;}
        if(!response.ok)return;
        const {webinar}=await response.json();
        if(webinar?.id!==webinarId||!webinar.on_demand||!webinar.video_url){
          link.hidden=true;
          return;
        }
        link.href=`/webinar/${encodeURIComponent(webinarId)}`;
        if(!window.PrepHubWebinarBrand?.applyWatchLink(webinarId,link))
          link.textContent=`Watch ${webinar.title}`;
        link.hidden=false;
      }catch{}
    }

    function showOffline(offline) {
      const screen=$("live-offline"), player=$("attendee-player");
      // During rollout an older attendee page can still reference this script.
      if(!screen||!player)return;
      screen.hidden=!offline;
      for(const id of ["state","title","status"])$(id).hidden=offline;
      if(offline)player.hidden=true;
    }

    async function poll() {
      try {
        const result = await request("status");
        lastStatusAt = performance.now();
        if ($("title").textContent !== result.title) {
          $("title").textContent = result.title;
          window.PrepHubWebinarBrand?.apply(webinarId, result.title, $("title"));
        }
        if (result.state === "live") {
          inBroadcast=true;
          showOffline(false);
          if(!kit)throw Error("The video player could not load. Refresh the page to try again.");
          const player=$("attendee-player");
          if(player)player.hidden=false;
          if (session !== result.session || !room) await connect(result.session);
          controls.render(result.activity);
          recordLiveWatch();
          setState("live", "Live");
          $("empty").textContent = "The broadcast is live. Video appears when the host turns it on.";
          setStatus("You're in the live webinar.");
        } else {
          disconnect();
          controls.render(null);
          showOffline(true);
          void updateOfflineRecordingLink();
          if(inBroadcast){
            inBroadcast=false;
            watchId=crypto.randomUUID();
            accumulatedWatchTime=0;
            nextWatchPulse=0;
          }
          const ended = result.state === "ended";
          setState(result.state, ended ? "Ended" : "Waiting");
          $("empty").textContent = ended ? "This broadcast has ended." : "Waiting for the host.";
          setStatus(ended ? "Thanks for joining." : "This page will connect when the host goes live.");
        }
      } catch (error) {
        if ([400, 404].includes(error.status)) {
          showOffline(false);
          disconnect();
          controls.render(null);
          setState("unavailable", "Unavailable");
          $("empty").textContent = "The attendee link is unavailable.";
          setStatus("Use the current attendee link from your host.");
          return;
        }
        if (performance.now() - Math.max(lastStatusAt, connectedAt || 0) > 75_000) {disconnect();controls.render(null)}
        if (!room) {
          showOffline(false);
          const player=$("attendee-player");
          if(player)player.hidden=true;
          setState("connecting", "Reconnecting");
          $("empty").textContent = "Waiting to reconnect.";
          setStatus(!kit ? "The video player could not load. Refresh the page to try again." : "The room will retry automatically.");
        }
      }
      if (!closed) setTimeout(poll, room ? 2_000 : 5_000);
    }

    if (!webinarId || !invite) {
      setState("unavailable", "Unavailable");
      $("empty").textContent = "The attendee link is incomplete.";
      setStatus("Open the full link you received from your host.");
      return;
    }
    await poll();
  }

  if (host && !kit) {
    setState("unavailable", "Unavailable");
    setStatus("The video player could not load. Refresh the page to try again.");
    return;
  }
  (host ? openHost() : openAttendee()).catch((error) => {
    setState("unavailable", "Unavailable");
    if (host && error.status === 401) $("sign-in").hidden = false;
    setStatus(error.message);
  });
})();
