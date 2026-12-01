(() => {
  const supabaseUrl = "https://fklchtsxahepzfzgcqdp.supabase.co";
  const publicKey = "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
  const params = new URLSearchParams(location.search);
  const webinarId = params.get("id");
  const invite = new URLSearchParams(location.hash.slice(1)).get("invite");
  const $ = (id) => document.getElementById(id);
  const kit = window.LivekitClient;
  const host = document.body.dataset.role === "host";

  const setStatus = (text) => { $("status").textContent = text; };
  function setState(name, label) {
    $("state").dataset.state = name;
    $("state").textContent = label;
  }
  async function request(action, options = {}) {
    const headers = { apikey: publicKey, "Content-Type": "application/json" };
    if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
    const { signal, session } = options;
    const response = await fetch(`${supabaseUrl}/functions/v1/webinar-live`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action, webinarId, session, ...(host ? {} : { invite }) }),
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
    $("empty").hidden = !!(camera || screen);
  }

  async function openHost() {
    const supabase = window.supabase.createClient(supabaseUrl, publicKey);
    const hostRequest = async (action, session) => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        $("sign-in").hidden = false;
        throw new Error("Sign in to open your private Live Room.");
      }
      return request(action, { session, bearer: data.session.access_token });
    };

    const setup = await hostRequest("setup");
    $("title").textContent = setup.title;
    const attendeeLink = new URL("/webinar/live/", location.origin);
    attendeeLink.searchParams.set("id", webinarId);
    attendeeLink.hash = new URLSearchParams({ invite: setup.invite }).toString();
    $("attendee-link").value = attendeeLink.href;
    $("share").hidden = false;
    $("studio").hidden = false;

    const captures = new Map();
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

    function render() {
      for (const [id, sources] of Object.entries(controlSources)) {
        const enabled = captures.has(sources[0]);
        $(id).setAttribute("aria-pressed", String(enabled));
        $(id).disabled = busy || (id === "screen" && !navigator.mediaDevices?.getDisplayMedia);
      }
      $("go").hidden = live;
      $("go").disabled = busy || !setup.configured || captures.size === 0;
      $("end").hidden = !live;
      $("end").disabled = busy;
      updatePreview();
    }

    function removeCapture(mediaSource) {
      const track = captures.get(mediaSource);
      if (!track) return;
      captures.delete(mediaSource);
      $("preview").querySelector(`[data-source="${mediaSource}"]`)?.remove();
      track.stop();
      if (room) void room.localParticipant.unpublishTrack(track, false).catch(() => {});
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

    async function stopBroadcast(message, closeForGuests = true) {
      clearInterval(heartbeat);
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
        if (sending) return;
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
          const stream = id === "screen"
            ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
            : await navigator.mediaDevices.getUserMedia({ video: id === "camera", audio: id === "microphone" });
          for (const track of stream.getTracks()) {
            storeCapture(sources[track.kind === "audio" && id === "screen" ? 1 : 0], track);
          }
          if (live) {
            for (const mediaSource of sources) {
              const track = captures.get(mediaSource);
              if (track) await room.localParticipant.publishTrack(track, { source: mediaSource });
            }
          }
          setStatus(live ? "Attendees can watch the broadcast." : setup.configured
            ? "Your preview is private. Choose Go live when you're ready."
            : "Private preview is available. Live streaming is awaiting its provider connection.");
        } catch (error) {
          for (const mediaSource of sources) removeCapture(mediaSource);
          setStatus(error.name === "NotAllowedError"
            ? "Browser permission was declined or the device picker was closed."
            : "That device could not be shared. Check your browser permissions and try again.");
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
        nextRoom.on(kit.RoomEvent.Disconnected, () => {
          if (live && room === nextRoom) void stopBroadcast("The broadcast disconnected.");
        });
        await nextRoom.connect(connection.url, connection.token);
        for (const [mediaSource, track] of captures) {
          await nextRoom.localParticipant.publishTrack(track, { source: mediaSource });
        }
        await hostRequest("go-live", currentSession);
        live = true;
        setState("live", "Live");
        setStatus("Attendees can watch the broadcast.");
        beginHeartbeat();
      } catch (error) {
        if (currentSession) await stopBroadcast(error.message);
        else setStatus(error.message);
      } finally {
        busy = false;
        render();
      }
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
    const elements = new Map();

    function remove(track) {
      elements.get(track)?.remove();
      track.detach();
      elements.delete(track);
      updatePreview();
    }

    function disconnect() {
      const previousRoom = room;
      room = null;
      session = null;
      $("audio").hidden = true;
      for (const track of elements.keys()) remove(track);
      if (previousRoom) void previousRoom.disconnect().catch(() => {});
    }

    async function connect(expectedSession) {
      disconnect();
      const connection = await request("join");
      if (closed || connection.session !== expectedSession) return;
      const nextRoom = new kit.Room({ adaptiveStream: true });
      room = nextRoom;
      session = connection.session;
      nextRoom.on(kit.RoomEvent.TrackSubscribed, (track, publication) => {
        if (room !== nextRoom) return;
        const element = track.attach();
        element.dataset.source = publication.source;
        elements.set(track, element);
        $("preview").append(element);
        updatePreview();
      });
      nextRoom.on(kit.RoomEvent.TrackUnsubscribed, remove);
      nextRoom.on(kit.RoomEvent.AudioPlaybackStatusChanged, () => {
        if (room === nextRoom) $("audio").hidden = nextRoom.canPlaybackAudio;
      });
      nextRoom.on(kit.RoomEvent.Disconnected, () => {
        if (room === nextRoom) disconnect();
      });
      try {
        await nextRoom.connect(connection.url, connection.token);
        connectedAt = performance.now();
        $("audio").hidden = nextRoom.canPlaybackAudio;
      } catch (error) {
        disconnect();
        throw error;
      }
    }

    $("audio").addEventListener("click", async () => {
      if (!room) return;
      await room.startAudio().catch(() => {});
      $("audio").hidden = !room || room.canPlaybackAudio;
    });
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted) {
        closed = true;
        disconnect();
      }
    });

    async function poll() {
      try {
        const result = await request("status");
        lastStatusAt = performance.now();
        $("title").textContent = result.title;
        if (result.state === "live") {
          if (session !== result.session || !room) await connect(result.session);
          setState("live", "Live");
          $("empty").textContent = "The broadcast is live. Video appears when the host turns it on.";
          setStatus("You're in the live webinar.");
        } else {
          disconnect();
          const ended = result.state === "ended";
          setState(result.state, ended ? "Ended" : "Waiting");
          $("empty").textContent = ended ? "This broadcast has ended." : "Waiting for the host.";
          setStatus(ended ? "Thanks for joining." : "This page will connect when the host goes live.");
        }
      } catch (error) {
        if ([400, 404].includes(error.status)) {
          disconnect();
          setState("unavailable", "Unavailable");
          $("empty").textContent = "The attendee link is unavailable.";
          setStatus("Use the current attendee link from your host.");
          return;
        }
        if (performance.now() - Math.max(lastStatusAt, connectedAt || 0) > 75_000) disconnect();
        if (!room) {
          setState("connecting", "Reconnecting");
          $("empty").textContent = "Waiting to reconnect.";
          setStatus("The room will retry automatically.");
        }
      }
      if (!closed) setTimeout(poll, room ? 4_000 : 5_000);
    }

    if (!webinarId || !invite) {
      setState("unavailable", "Unavailable");
      $("empty").textContent = "The attendee link is incomplete.";
      setStatus("Open the full link you received from your host.");
      return;
    }
    await poll();
  }

  if (!kit) {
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
