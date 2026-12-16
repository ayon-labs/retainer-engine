"use client";

import { useEffect, useRef, useState } from "react";
import { rms, TALK_THRESHOLD } from "@/lib/audio-level";
import { connectPracticeCall, type PracticeConnection } from "@/lib/realtime-browser";
import { emptyLive, endCallOutput, noteRealtimeEvent, type LiveState } from "@/lib/realtime-events";
import {
  ARCHETYPES,
  CALL_TYPES,
  archetypeLabel,
  bookedLabel,
  callTypeLabel,
  difficultyLabel,
  formatScore,
} from "@/lib/labels";
import { CALL_CAP_MS } from "@/lib/limits";
import { startRoomTone } from "@/lib/room-tone";
import { READ_TOKEN_HEADER } from "@/lib/session-token";

type ProspectCard = { id: string; name: string; firm: string; market: string };

type Stage = { key: string; label: string; score: number | null };

type Scorecard = {
  booked: boolean | null;
  decisionMakersConfirmed: boolean | null;
  stages: Stage[];
  overall: number | null;
  objections: string | null;
  biggestMistake: string | null;
  whatToSayInstead: string | null;
};

type Turn = { role: "agent" | "user"; content: string };

type Phase = "setup" | "connecting" | "live" | "scoring" | "done";

type CreateBody = {
  call_id: string;
  client_secret: string;
  read_token: string;
  prospect_name: string;
  firm_name: string;
  market: string;
  archetype: string;
  call_type: string;
  difficulty: string;
  gatekeeper: "yes" | "no";
  error?: string;
};

const SESSION_KEY = "setter-practice-session";
const NAME_KEY = "setter-practice-name";

type SavedSession = {
  callId: string;
  readToken: string;
  setterName: string;
  prospectName: string;
  firmName: string;
  market: string;
  archetype: string;
  callType: string;
  difficulty: string;
  gatekeeper: "yes" | "no";
  startedAt: number;
  turns: Turn[];
};

export function PracticeConsole() {
  const [setterName, setSetterName] = useState("");
  const [difficulty, setDifficulty] = useState(4);
  const [archetype, setArchetype] = useState("random");
  const [callType, setCallType] = useState("opt_in");
  const [gatekeeper, setGatekeeper] = useState(false);
  const [ambience, setAmbience] = useState(true);
  const [prospect, setProspect] = useState<ProspectCard | null>(null);
  const [phase, setPhase] = useState<Phase>("setup");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [youTalking, setYouTalking] = useState(false);
  const [prospectTalking, setProspectTalking] = useState(false);
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [transcript, setTranscript] = useState<Turn[]>([]);
  const [round, setRound] = useState<SavedSession | null>(null);

  const connectionRef = useRef<PracticeConnection | null>(null);
  const liveRef = useRef<LiveState>(emptyLive());
  const endingRef = useRef(false);
  const ambienceRef = useRef(true);
  const stopToneRef = useRef<(() => void) | null>(null);
  ambienceRef.current = ambience;
  const callIdRef = useRef("");
  const connectedRef = useRef(false);
  const pollAbort = useRef<AbortController | null>(null);
  const stopMicRef = useRef<(() => void) | null>(null);
  const prospectTimer = useRef<number>(0);
  const youTimer = useRef<number>(0);
  const capTriggered = useRef(false);
  const starting = useRef(false);
  const readTokenRef = useRef("");

  useEffect(() => {
    const savedName = sessionStorage.getItem(NAME_KEY);
    if (savedName) setSetterName(savedName);
    void drawProspect();
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as SavedSession;
      if (!saved.callId || !saved.readToken || Date.now() - saved.startedAt > 6 * 60 * 60 * 1000) return;
      setRound(saved);
      readTokenRef.current = saved.readToken;
      if (!saved.turns?.length) return;
      setTranscript(saved.turns);
      setPhase("scoring");
      beginScore(saved.callId, saved.readToken, saved.turns);
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
    }
    return () => {
      pollAbort.current?.abort();
      stopToneRef.current?.();
      stopMicRef.current?.();
      connectionRef.current?.stop();
    };
    // Resume once on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== "live" || startedAt == null) return;
    const id = window.setInterval(() => {
      const next = Date.now() - startedAt;
      setElapsed(next);
      if (next >= CALL_CAP_MS && !capTriggered.current) {
        capTriggered.current = true;
        hangUp("The 20 minute cap ended this practice call.");
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [phase, startedAt]);

  async function drawProspect() {
    try {
      const response = await fetch("/api/prospect", { cache: "no-store" });
      if (!response.ok) throw new Error("draw failed");
      const body = (await response.json()) as ProspectCard;
      setProspect(body);
    } catch {
      setProspect(null);
    }
  }

  const savedRef = useRef<SavedSession | null>(null);

  function remember(saved: SavedSession) {
    savedRef.current = saved;
    setRound(saved);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(saved));
    sessionStorage.setItem(NAME_KEY, saved.setterName);
  }

  function beginScore(callId: string, token: string, turns: Turn[]) {
    pollAbort.current?.abort();
    const controller = new AbortController();
    pollAbort.current = controller;
    void submitScore(callId, token, turns, controller.signal);
  }

  async function submitScore(callId: string, token: string, turns: Turn[], signal: AbortSignal) {
    if (turns.length === 0) {
      setError("The call ended before there was anything to score.");
      setPhase("done");
      return;
    }
    try {
      const response = await fetch(`/api/calls/${encodeURIComponent(callId)}`, {
        method: "POST",
        cache: "no-store",
        signal,
        headers: { "Content-Type": "application/json", [READ_TOKEN_HEADER]: token },
        body: JSON.stringify({ turns }),
      });
      const body = (await response.json()) as {
        ready?: boolean;
        error?: string;
        scorecard?: Scorecard;
        transcript?: Turn[];
      };
      if (!response.ok) {
        setError(body.error || "The scorecard didn't load.");
        setPhase("done");
        return;
      }
      if (body.ready && body.scorecard) {
        setScorecard(body.scorecard);
        setTranscript(body.transcript ?? turns);
        setError("");
        setPhase("done");
        return;
      }
      await pollScore(callId, token, signal);
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      setError("The scorecard didn't load.");
      setPhase("done");
    }
  }

  async function pollScore(callId: string, token: string, signal: AbortSignal) {
    const deadline = Date.now() + 60 * 1000;
    while (Date.now() < deadline && !signal.aborted) {
      await sleep(2000, signal);
      if (signal.aborted) return;
      try {
        const response = await fetch(`/api/calls/${encodeURIComponent(callId)}`, {
          cache: "no-store",
          signal,
          headers: { [READ_TOKEN_HEADER]: token },
        });
        const body = (await response.json()) as { ready?: boolean; error?: string; scorecard?: Scorecard; transcript?: Turn[] };
        if (!response.ok) {
          setError(body.error || "The scorecard didn't load.");
          setPhase("done");
          return;
        }
        if (body.ready && body.scorecard) {
          setScorecard(body.scorecard);
          setTranscript(body.transcript ?? []);
          setError("");
          setPhase("done");
          return;
        }
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      }
    }
    if (!signal.aborted) {
      setError("The scorecard is still processing. Check the leaderboard in a minute.");
      setPhase("done");
    }
  }

  function stopTone() {
    stopToneRef.current?.();
    stopToneRef.current = null;
  }

  function setTone(on: boolean) {
    setAmbience(on);
    ambienceRef.current = on;
    if (!on) {
      stopTone();
      return;
    }
    if (connectedRef.current && !stopToneRef.current) stopToneRef.current = startRoomTone();
  }

  function stopMic() {
    window.clearTimeout(youTimer.current);
    window.clearTimeout(prospectTimer.current);
    stopMicRef.current?.();
    stopMicRef.current = null;
    setYouTalking(false);
    setProspectTalking(false);
  }

  function watchLevel(stream: MediaStream, mark: (talking: boolean) => void, timer: { current: number }) {
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      const data = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(data);
      if (rms(data) > TALK_THRESHOLD) {
        mark(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => mark(false), 280);
      }
      requestAnimationFrame(tick);
    };
    tick();
    const previous = stopMicRef.current;
    stopMicRef.current = () => {
      stopped = true;
      previous?.();
      void context.close();
    };
  }

  function hangUp(reason?: string) {
    const turns = liveRef.current.turns;
    connectionRef.current?.stop();
    connectionRef.current = null;
    stopTone();
    stopMic();
    connectedRef.current = false;
    if (reason) setNotice(reason);
    setPhase("scoring");
    if (savedRef.current) remember({ ...savedRef.current, turns });
    if (callIdRef.current) beginScore(callIdRef.current, readTokenRef.current, turns);
  }

  async function startCall() {
    if (starting.current) return;
    starting.current = true;
    const name = setterName.trim();
    if (!name) {
      starting.current = false;
      setError("Enter your name so the leaderboard can track your scores.");
      return;
    }
    setError("");
    setNotice("");
    setScorecard(null);
    setTranscript([]);
    setElapsed(0);
    capTriggered.current = false;
    setPhase("connecting");
    try {
      const response = await fetch("/api/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setterName: name,
          difficulty,
          archetype,
          callType,
          gatekeeper,
          prospectId: prospect?.id,
        }),
      });
      const body = (await response.json()) as CreateBody;
      if (!response.ok || !body.call_id || !body.client_secret || !body.read_token) {
        setError(body.error || "The practice call didn't start.");
        setPhase("setup");
        return;
      }
      readTokenRef.current = body.read_token;
      liveRef.current = emptyLive();
      endingRef.current = false;
      const saved: SavedSession = {
        callId: body.call_id,
        readToken: body.read_token,
        setterName: name,
        prospectName: body.prospect_name,
        firmName: body.firm_name,
        market: body.market,
        archetype: body.archetype,
        callType: body.call_type,
        difficulty: body.difficulty,
        gatekeeper: body.gatekeeper,
        startedAt: Date.now(),
        turns: [],
      };
      callIdRef.current = body.call_id;
      remember(saved);
      setProspect({ id: prospect?.id ?? "", name: body.prospect_name, firm: body.firm_name, market: body.market });

      const connection = await connectPracticeCall({
        clientSecret: body.client_secret,
        onOpen: () => {
          connectedRef.current = true;
          setStartedAt(Date.now());
          setPhase("live");
          setError("");
          if (ambienceRef.current && !stopToneRef.current) stopToneRef.current = startRoomTone();
        },
        onLocalStream: (stream) => watchLevel(stream, setYouTalking, youTimer),
        onRemoteStream: (stream) => watchLevel(stream, setProspectTalking, prospectTimer),
        onClose: () => {
          if (!connectedRef.current && !liveRef.current.turns.length) return;
          connectedRef.current = false;
        },
        onEvent: (event) => {
          const next = noteRealtimeEvent(liveRef.current, event);
          liveRef.current = next;
          setTranscript(next.turns);
          if (savedRef.current) remember({ ...savedRef.current, turns: next.turns });
          if (next.endCallId && !endingRef.current) {
            endingRef.current = true;
            connectionRef.current?.send(endCallOutput(next.endCallId));
            window.setTimeout(() => hangUp("The prospect ended the call."), 1600);
          }
        },
      });
      connectionRef.current = connection;
    } catch (err) {
      setError(friendlyCallError(err));
      connectionRef.current?.stop();
      connectionRef.current = null;
      setPhase(liveRef.current.turns.length ? "scoring" : "setup");
      if (callIdRef.current && liveRef.current.turns.length) {
        beginScore(callIdRef.current, readTokenRef.current, liveRef.current.turns);
      }
    } finally {
      starting.current = false;
    }
  }

  function practiceAgain() {
    pollAbort.current?.abort();
    connectionRef.current?.stop();
    connectionRef.current = null;
    stopTone();
    stopMic();
    callIdRef.current = "";
    connectedRef.current = false;
    savedRef.current = null;
    liveRef.current = emptyLive();
    sessionStorage.removeItem(SESSION_KEY);
    setRound(null);
    setScorecard(null);
    setTranscript([]);
    setError("");
    setNotice("");
    setPhase("setup");
    void drawProspect();
  }

  const shown = round;
  const inCall = phase === "connecting" || phase === "live";
  const remaining = CALL_CAP_MS - elapsed;

  return (
    <section className="panel">
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {phase === "setup" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void startCall();
          }}
        >
          <label className="field">
            <span>Setter name</span>
            <input
              type="text"
              name="setterName"
              required
              maxLength={40}
              autoComplete="name"
              value={setterName}
              onChange={(event) => setSetterName(event.target.value)}
              placeholder="Your name"
            />
          </label>

          <div className="field">
            <div className="difficulty">
              <span>Difficulty</span>
              <strong className="pill">
                {difficulty} · {difficultyLabel(difficulty)}
              </strong>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={difficulty}
              aria-valuemin={1}
              aria-valuemax={10}
              aria-valuenow={difficulty}
              aria-valuetext={`${difficulty}, ${difficultyLabel(difficulty)}`}
              onChange={(event) => setDifficulty(Number(event.target.value))}
            />
            <p className="bands">
              <span>1–3 Warm</span>
              <span>4–6 Guarded</span>
              <span>7–8 Skeptical</span>
              <span>9–10 Brutal</span>
            </p>
          </div>

          <div className="grid">
            <label className="field">
              <span>Prospect type</span>
              <select value={archetype} onChange={(event) => setArchetype(event.target.value)}>
                <option value="random">Random</option>
                {ARCHETYPES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Call type</span>
              <select value={callType} onChange={(event) => setCallType(event.target.value)}>
                {CALL_TYPES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="switch-row">
            <span id="gatekeeper-label" className="label">
              Gatekeeper
            </span>
            <button
              type="button"
              className={gatekeeper ? "switch on" : "switch"}
              aria-pressed={gatekeeper}
              aria-labelledby="gatekeeper-label"
              onClick={() => setGatekeeper((value) => !value)}
            >
              <span className="knob" aria-hidden="true" />
              {gatekeeper ? "Yes" : "No"}
            </button>
          </div>
          {gatekeeper ? <p className="note">The call starts with the receptionist.</p> : null}

          <div className="switch-row">
            <span id="ambience-label" className="label">
              Background
            </span>
            <button
              type="button"
              className={ambience ? "switch on" : "switch"}
              aria-pressed={ambience}
              aria-labelledby="ambience-label"
              onClick={() => setTone(!ambience)}
            >
              <span className="knob" aria-hidden="true" />
              {ambience ? "On" : "Off"}
            </button>
          </div>
          <p className="note">Very quiet office noise, so the call feels like a phone.</p>

          <div className="lead">
            <span className="label">Lead card</span>
            {prospect ? (
              <>
                <strong>{prospect.name}</strong>
                <span>{prospect.firm}</span>
                <span>{prospect.market}</span>
              </>
            ) : (
              <span>Drawing a fictional prospect…</span>
            )}
            <button type="button" onClick={() => void drawProspect()}>
              New prospect
            </button>
          </div>

          <p className="note">Say “coach mode” at the end of the call to get spoken feedback.</p>
          <div className="actions">
            <button className="btn" type="submit" disabled={phase !== "setup"}>
              Start call
            </button>
          </div>
        </form>
      ) : null}

      {inCall || phase === "scoring" ? (
        <div>
          <div className="lead">
            <span className="label">Lead card</span>
            <strong>{shown?.prospectName ?? prospect?.name ?? "Prospect"}</strong>
            <span>{shown?.firmName ?? prospect?.firm}</span>
            <span>{shown?.market ?? prospect?.market}</span>
            <span>
              {shown ? callTypeLabel(shown.callType) : callTypeLabel(callType)}
              {shown?.gatekeeper === "yes" || (!shown && gatekeeper) ? " · Gatekeeper" : ""}
              {" · "}
              Difficulty {shown?.difficulty ?? difficulty}
            </span>
          </div>
          <div className="call-top">
            <p className="status" aria-live="polite">
              <span className={phase === "live" ? "dot live" : "dot"} />
              {phase === "connecting" ? "Connecting — allow the microphone" : null}
              {phase === "live" ? "Live" : null}
              {phase === "scoring" ? "Scoring the call" : null}
            </p>
            <p className={remaining < 60_000 && phase === "live" ? "timer warn" : "timer"}>
              {formatClock(phase === "live" ? elapsed : elapsed)}
            </p>
          </div>
          <div className="meters" aria-live="polite">
            <p className={youTalking ? "meter on" : "meter"}>
              <span className={youTalking ? "dot talk" : "dot"} /> You
            </p>
            <p className={prospectTalking ? "meter on" : "meter"}>
              <span className={prospectTalking ? "dot talk" : "dot"} /> Prospect
            </p>
          </div>
          <div className="switch-row">
            <span id="live-ambience-label" className="label">
              Background
            </span>
            <button
              type="button"
              className={ambience ? "switch on" : "switch"}
              aria-pressed={ambience}
              aria-labelledby="live-ambience-label"
              onClick={() => setTone(!ambience)}
            >
              <span className="knob" aria-hidden="true" />
              {ambience ? "On" : "Off"}
            </button>
          </div>
          {notice ? <p className="note">{notice}</p> : null}
          <p className="note">Calls cap at 20:00. Say “coach mode” at the end for spoken feedback.</p>
          {phase !== "scoring" ? (
            <button className="btn danger" type="button" onClick={() => hangUp()}>
              Hang up
            </button>
          ) : (
            <p className="note">Waiting for the scorecard…</p>
          )}
        </div>
      ) : null}

      {phase === "done" && scorecard ? (
        <ScorecardView
          scorecard={scorecard}
          transcript={transcript}
          prospectName={shown?.prospectName ?? "Prospect"}
          setterName={shown?.setterName ?? setterName}
          archetype={shown?.archetype ?? archetype}
          onAgain={practiceAgain}
        />
      ) : null}

      {phase === "done" && !scorecard ? (
        <div className="actions">
          <button className="btn" type="button" onClick={practiceAgain}>
            Back to setup
          </button>
        </div>
      ) : null}
    </section>
  );
}

function ScorecardView({
  scorecard,
  transcript,
  prospectName,
  setterName,
  archetype,
  onAgain,
}: {
  scorecard: Scorecard;
  transcript: Turn[];
  prospectName: string;
  setterName: string;
  archetype: string;
  onAgain: () => void;
}) {
  return (
    <div>
      <div className="score-head">
        <div>
          <span className="label">Overall</span>
          <div className="overall">{formatScore(scorecard.overall)}</div>
        </div>
        <p className="note">Six or higher is ready to dial live leads on this scorecard. Prospect type: {archetypeLabel(archetype)}.</p>
      </div>
      <div className="badges">
        <span className={scorecard.booked ? "badge on" : "badge"}>{bookedLabel(scorecard.booked)}</span>
        <span className={scorecard.decisionMakersConfirmed ? "badge on" : "badge"}>
          Decision makers {scorecard.decisionMakersConfirmed ? "confirmed" : "not confirmed"}
        </span>
      </div>
      {scorecard.stages.map((stage) => (
        <div className="stage" key={stage.key}>
          <div>
            <span>{stage.label}</span>
            <span>{formatScore(stage.score)}</span>
          </div>
          <div className="bar" role="meter" aria-valuemin={0} aria-valuemax={10} aria-valuenow={stage.score ?? 0} aria-label={stage.label}>
            <span style={{ width: `${((stage.score ?? 0) / 10) * 100}%` }} />
          </div>
        </div>
      ))}
      <div className="quotes">
        <blockquote>
          <span className="label">Objections raised</span>
          <p>{scorecard.objections || "None noted."}</p>
        </blockquote>
        <blockquote>
          <span className="label">Biggest mistake</span>
          <p>{scorecard.biggestMistake || "None noted."}</p>
        </blockquote>
        <blockquote>
          <span className="label">What to say instead</span>
          <p>{scorecard.whatToSayInstead || "—"}</p>
        </blockquote>
      </div>
      <h2>Transcript</h2>
      <div className="transcript">
        {transcript.length === 0 ? <p className="empty">No transcript came back with this call.</p> : null}
        {transcript.map((turn, index) => (
          <p className="turn" key={`${turn.role}-${index}`}>
            <span className="who">{turn.role === "agent" ? prospectName : setterName || "Setter"}</span>
            {turn.content}
          </p>
        ))}
      </div>
      <div className="actions" style={{ marginTop: 18 }}>
        <button className="btn" type="button" onClick={onAgain}>
          Practice again
        </button>
        <a className="btn ghost" href="/leaderboard">
          Leaderboard
        </a>
      </div>
    </div>
  );
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.min(Math.floor(ms / 1000), 20 * 60));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function friendlyCallError(error: unknown) {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "The call hit an error.";
  if (/permission|notallowed|denied|microphone/i.test(message)) {
    return "Allow the microphone to start the practice call.";
  }
  return message || "The call hit an error.";
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
