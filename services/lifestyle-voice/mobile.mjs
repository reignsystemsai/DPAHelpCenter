import {createOwnerVoiceBridge} from "./bridge.mjs";

const METHOD = "lifestyle_voice_owner";

// adapters are the existing authenticated Site services. The room never sees their bearer token.
export function mountLifestyleVoice({button,statusText,audioHost,Room,RoomEvent,Track,startSession,approvals,workerStatus,enqueue,showReadback}) {
  let active = null;
  let timer = null;

  async function stop() {
    const stopping = active;
    active = null;
    clearTimeout(timer);
    stopping?.bridge.close();
    await stopping?.room.disconnect();
    audioHost.replaceChildren();
    button.textContent = "Talk to Lifestyle 6";
    button.disabled = false;
  }

  button.addEventListener("click",async () => {
    if (active) {
      await stop();
      statusText.textContent = "Voice session ended.";
      return;
    }
    button.disabled = true;
    statusText.textContent = "Connecting…";
    let room;
    try {
      const session = await startSession();
      room = new Room();
      const bridge = createOwnerVoiceBridge({agentIdentity:session.agentIdentity,approvals,status:workerStatus,
        enqueue,presentation:showReadback});
      room.registerRpcMethod(METHOD,bridge.handle);
      room.on(RoomEvent.TrackSubscribed,(track,_publication,person) => {
        if (track.kind === Track.Kind.Audio && person.identity === session.agentIdentity) audioHost.append(track.attach());
      });
      room.on(RoomEvent.TrackUnsubscribed,(track) => track.detach().forEach(el => el.remove()));
      room.on(RoomEvent.Disconnected,() => { if (active?.room === room) void stop(); });
      active = {room,bridge};
      await room.connect(session.url,session.token);
      await room.startAudio();
      await room.localParticipant.setMicrophoneEnabled(true);
      timer = setTimeout(() => { void stop(); statusText.textContent = "Voice session ended."; },session.maxSessionSeconds*1000);
      button.textContent = "End voice session";
      statusText.textContent = "Connected. You can speak now.";
      button.disabled = false;
    } catch {
      await stop();
      statusText.textContent = "Could not start voice. Check microphone access and sign-in.";
    }
  });
  return stop;
}
