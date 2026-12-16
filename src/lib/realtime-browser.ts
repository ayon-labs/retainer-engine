import { realtimeFailureMessage } from "@/lib/realtime-error";

export const REALTIME_CALLS_URL = "https://api.openai.com/v1/realtime/calls";

export type PracticeConnection = {
  stop: () => void;
  send: (payload: string) => void;
};

export async function connectPracticeCall(options: {
  clientSecret: string;
  onEvent: (event: unknown) => void;
  onOpen: () => void;
  onLocalStream: (stream: MediaStream) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onClose: () => void;
}): Promise<PracticeConnection> {
  const pc = new RTCPeerConnection();
  const audio = new Audio();
  audio.autoplay = true;
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    options.onClose();
  };
  pc.ontrack = (event) => {
    const stream = event.streams[0];
    if (!stream) return;
    audio.srcObject = stream;
    void audio.play().catch(() => undefined);
    options.onRemoteStream(stream);
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "disconnected" || pc.connectionState === "closed") {
      finish();
    }
  };

  let local: MediaStream;
  try {
    local = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    pc.close();
    throw error;
  }
  options.onLocalStream(local);
  for (const track of local.getTracks()) pc.addTrack(track, local);

  const channel = pc.createDataChannel("oai-events");
  channel.addEventListener("message", (event) => {
    if (typeof event.data !== "string") return;
    try {
      options.onEvent(JSON.parse(event.data));
    } catch {
      // Ignore a malformed realtime event.
    }
  });
  channel.addEventListener("open", () => {
    options.onOpen();
    channel.send(JSON.stringify({ type: "response.create" }));
  });
  channel.addEventListener("close", finish);

  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIce(pc);
    const sdp = pc.localDescription?.sdp;
    if (!sdp) throw new Error("The practice call didn't connect.");

    const response = await fetch(REALTIME_CALLS_URL, {
      method: "POST",
      body: sdp,
      headers: {
        Authorization: `Bearer ${options.clientSecret}`,
        "Content-Type": "application/sdp",
      },
    });
    const answer = await response.text();
    if (!response.ok) throw new Error(realtimeFailureMessage(response.status, answer));
    if (!answer.includes("v=")) throw new Error(realtimeFailureMessage(response.status, answer));
    await pc.setRemoteDescription({ type: "answer", sdp: answer });
  } catch (error) {
    local.getTracks().forEach((track) => track.stop());
    pc.close();
    throw error;
  }

  return {
    send(payload: string) {
      if (channel.readyState === "open") channel.send(payload);
    },
    stop() {
      channel.close();
      local.getTracks().forEach((track) => track.stop());
      pc.close();
      audio.pause();
      audio.srcObject = null;
      finish();
    },
  };
}

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", onState);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = window.setTimeout(done, 2500);
    pc.addEventListener("icegatheringstatechange", onState);
  });
}
