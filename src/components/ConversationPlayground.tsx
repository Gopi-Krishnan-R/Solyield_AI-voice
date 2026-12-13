import { useEffect, useRef, useState } from "react";
import {
  MockAgentAdapter,
  type AgentMessage,
  type ScenarioId,
} from "../agents/AgentAdapter";
import { decodeAudioFileTo16kMono } from "../audio/audioUtils";
import { normalizeTextForSpeech } from "../domain/ttsNormalizer";
import { SpeechT5Engine } from "../engines/SpeechT5Engine";
import type { AudioResult } from "../engines/VoiceEngine";
import { WhisperEngine } from "../engines/WhisperEngine";
import ErrorBanner from "./ErrorBanner";
import {
  CheckIcon,
  CpuIcon,
  MessageSquareIcon,
  MicIcon,
  PlayIcon,
  RotateCcwIcon,
  StopIcon,
  VolumeIcon,
  XIcon,
} from "./Icons";
import StatusBadge, { type StatusTone } from "./StatusBadge";

interface ConversationTurnItem extends AgentMessage {
  normalizedText?: string;
}

function createSessionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `session-${crypto.randomUUID()}`;
  }
  return `session-${Date.now()}`;
}

function formatSecondsClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatScenarioLabel(scenario?: ScenarioId | "fallback"): string {
  switch (scenario) {
    case "solar_generation":
      return "PV-1024 Generation";
    case "inverter_alarm":
      return "Inverter 3 Alarm 039";
    case "battery_grid":
      return "BESS-07 Telemetry";
    case "fallback":
      return "Unmatched Query";
    default:
      return "Local Session";
  }
}

export default function ConversationPlayground() {
  const whisperRef = useRef<WhisperEngine | null>(null);
  const ttsRef = useRef<SpeechT5Engine | null>(null);
  const agentRef = useRef<MockAgentAdapter>(new MockAgentAdapter());
  const [sessionId] = useState<string>(createSessionId);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const playbackStartTimeRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  const asrRequestIdRef = useRef(0);
  const turnRequestIdRef = useRef(0);
  const submittingRef = useRef(false);

  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [whisperReady, setWhisperReady] = useState(false);
  const [ttsReady, setTtsReady] = useState(false);

  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [submittingTurn, setSubmittingTurn] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);

  const [status, setStatus] = useState("Models not loaded");
  const [error, setError] = useState("");

  const [automaticTranscript, setAutomaticTranscript] = useState("");
  const [editableTranscript, setEditableTranscript] = useState("");
  const [asrLatencyMs, setAsrLatencyMs] = useState<number | null>(null);

  const [messages, setMessages] = useState<ConversationTurnItem[]>([]);
  const [latestOriginalResponse, setLatestOriginalResponse] = useState("");
  const [latestNormalizedResponse, setLatestNormalizedResponse] = useState("");
  const [lastAudioResult, setLastAudioResult] = useState<AudioResult | null>(
    null,
  );
  const [firstAudioMs, setFirstAudioMs] = useState<number | null>(null);
  const [totalSynthesisMs, setTotalSynthesisMs] = useState<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackPositionSec, setPlaybackPositionSec] = useState(0);
  const [playbackDurationSec, setPlaybackDurationSec] = useState(0);

  function stopMicrophoneStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function stopPlaybackAnimation() {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }

  function detachAndStopSource() {
    stopPlaybackAnimation();
    const activeSource = sourceRef.current;
    if (activeSource) {
      activeSource.onended = null;
      try {
        activeSource.stop();
      } catch {
        // Ignore if source already stopped
      }
      sourceRef.current = null;
    }
  }

  useEffect(() => {
    const activeAsrReqRef = asrRequestIdRef;
    const activeTurnReqRef = turnRequestIdRef;

    return () => {
      activeAsrReqRef.current++;
      activeTurnReqRef.current++;

      if (recorderRef.current?.state === "recording") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
      if (sourceRef.current) {
        sourceRef.current.onended = null;
        try {
          sourceRef.current.stop();
        } catch {
          // Ignore if source already stopped
        }
        sourceRef.current = null;
      }

      void whisperRef.current?.dispose();
      void ttsRef.current?.dispose();
      void audioContextRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;

    const startedAt = Date.now();
    const timerId = window.setInterval(() => {
      setRecordingSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);

    return () => window.clearInterval(timerId);
  }, [recording]);

  async function ensureAudioContext(sampleRate: number): Promise<AudioContext> {
    const context =
      audioContextRef.current ?? new AudioContext({ sampleRate });
    audioContextRef.current = context;

    if (context.state === "suspended") {
      await context.resume();
    }

    return context;
  }

  async function startAudioPlayback(buffer: AudioBuffer) {
    const context = await ensureAudioContext(buffer.sampleRate);
    detachAndStopSource();

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);

    sourceRef.current = source;
    playbackStartTimeRef.current = context.currentTime;

    source.onended = () => {
      if (sourceRef.current === source) {
        sourceRef.current = null;
        stopPlaybackAnimation();
        setIsPlaying(false);
        setPlaybackPositionSec(0);
        setStatus("Playback complete");
      }
    };

    setIsPlaying(true);
    setPlaybackPositionSec(0);
    setStatus("Playing response audio");
    source.start(0, 0);

    const tick = () => {
      if (sourceRef.current !== source) return;
      const elapsed = context.currentTime - playbackStartTimeRef.current;
      setPlaybackPositionSec(Math.max(0, Math.min(elapsed, buffer.duration)));
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }

  function playAudio() {
    const buffer = audioBufferRef.current;
    if (!buffer || synthesizing || isPlaying) return;
    void startAudioPlayback(buffer);
  }

  function replayAudio() {
    const buffer = audioBufferRef.current;
    if (!buffer || synthesizing) return;
    void startAudioPlayback(buffer);
  }

  function stopAudio() {
    detachAndStopSource();
    setIsPlaying(false);
    setPlaybackPositionSec(0);
    if (audioBufferRef.current) {
      setStatus("Playback stopped");
    }
  }

  async function loadModels() {
    if (loadingModels || modelsReady) return;

    setLoadingModels(true);
    setError("");

    let whisperEngine = whisperRef.current;
    let ttsEngine = ttsRef.current;

    try {
      if (!whisperEngine) {
        setStatus("Loading Whisper ASR...");
        whisperEngine = new WhisperEngine();
        await whisperEngine.initialize({ dtype: "q8" });
        whisperRef.current = whisperEngine;
        setWhisperReady(true);
      }

      if (!ttsEngine) {
        setStatus("Loading SpeechT5 and HiFi-GAN...");
        ttsEngine = new SpeechT5Engine();
        await ttsEngine.initialize({
          dtype: "fp32",
          localFilesOnly: false,
        });
        ttsRef.current = ttsEngine;
        setTtsReady(true);
      }

      setModelsReady(true);
      setStatus("Whisper ASR and SpeechT5 TTS ready");
    } catch (err) {
      if (!whisperRef.current && whisperEngine) {
        await whisperEngine.dispose();
      }
      if (!ttsRef.current && ttsEngine) {
        await ttsEngine.dispose();
      }
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Model initialization failed");
    } finally {
      setLoadingModels(false);
    }
  }

  async function transcribeRecordedFile(file: File, requestId: number) {
    const whisper = whisperRef.current;

    if (!whisper) {
      setError("Load the voice engines first.");
      setTranscribing(false);
      return;
    }

    setError("");

    try {
      setStatus("Validating and decoding recorded audio...");
      const audio = await decodeAudioFileTo16kMono(file);

      if (requestId !== asrRequestIdRef.current) return;

      setStatus("Transcribing with Whisper...");
      const result = await whisper.transcribe(audio, 16000);

      if (requestId !== asrRequestIdRef.current) return;

      if (!result.text) {
        throw new Error("No speech was recognized in this recording.");
      }

      setAutomaticTranscript(result.text);
      setEditableTranscript(result.text);
      setAsrLatencyMs(result.latencyMs);
      setStatus("Transcript ready — review and click Confirm and Send");
    } catch (err) {
      if (requestId !== asrRequestIdRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Transcription failed");
    } finally {
      if (requestId === asrRequestIdRef.current) {
        setTranscribing(false);
      }
    }
  }

  async function startRecording() {
    if (
      !modelsReady ||
      recording ||
      transcribing ||
      submittingTurn ||
      synthesizing
    ) {
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone recording is not supported by this browser.");
      return;
    }

    setError("");

    try {
      setStatus("Requesting microphone permission...");

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;
      chunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      const requestId = ++asrRequestIdRef.current;
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stopMicrophoneStream();
        setRecording(false);
        recorderRef.current = null;

        if (requestId !== asrRequestIdRef.current) return;

        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        chunksRef.current = [];

        const file = new File([blob], "conversation-recording.webm", {
          type: blob.type,
        });

        void transcribeRecordedFile(file, requestId);
      };

      recorder.start();
      setRecordingSeconds(0);
      setRecording(true);
      setTranscribing(true);
      setStatus("Recording... Stop when finished.");
    } catch (err) {
      stopMicrophoneStream();
      setRecording(false);
      setTranscribing(false);
      setError(
        err instanceof Error
          ? err.message
          : "Microphone permission was denied or unavailable.",
      );
      setStatus("Microphone unavailable");
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      setStatus("Finalizing recording...");
      recorder.stop();
    }
  }

  function discardPendingTranscript() {
    if (transcribing || submittingTurn || synthesizing) return;
    setAutomaticTranscript("");
    setEditableTranscript("");
    setAsrLatencyMs(null);
    setError("");
    setStatus(modelsReady ? "Ready to record next turn" : "Models not loaded");
  }

  async function confirmAndSend() {
    const confirmedText = editableTranscript.trim();
    const ttsEngine = ttsRef.current;

    if (
      !confirmedText ||
      !modelsReady ||
      !ttsEngine ||
      submittingRef.current ||
      submittingTurn ||
      synthesizing ||
      recording ||
      transcribing
    ) {
      return;
    }

    submittingRef.current = true;
    const turnId = ++turnRequestIdRef.current;

    setSubmittingTurn(true);
    setError("");
    setStatus("Sending confirmed transcript to MockAgentAdapter...");

    try {
      const response = await agentRef.current.sendMessage(confirmedText, {
        sessionId,
        history: messages,
      });

      if (turnId !== turnRequestIdRef.current) return;

      const normalizedSpeech = normalizeTextForSpeech(response.text);
      const now = Date.now();

      const userMessage: ConversationTurnItem = {
        id: `${sessionId}-user-${now}-${turnId}`,
        role: "user",
        text: confirmedText,
        timestampMs: now,
        scenario: response.scenario,
      };

      const agentMessage: ConversationTurnItem = {
        id: `${sessionId}-agent-${now}-${turnId}`,
        role: "agent",
        text: response.text,
        normalizedText: normalizedSpeech,
        timestampMs: now,
        scenario: response.scenario,
      };

      setMessages((prev) => [...prev, userMessage, agentMessage]);
      setAutomaticTranscript("");
      setEditableTranscript("");
      setAsrLatencyMs(null);

      setLatestOriginalResponse(response.text);
      setLatestNormalizedResponse(normalizedSpeech);
      setSubmittingTurn(false);
      setSynthesizing(true);
      setFirstAudioMs(null);
      setTotalSynthesisMs(null);
      setStatus("Synthesizing agent response with SpeechT5...");

      detachAndStopSource();
      setIsPlaying(false);
      setPlaybackPositionSec(0);

      const audioResult = await ttsEngine.synthesize(response.text);

      if (turnId !== turnRequestIdRef.current) return;

      const context = await ensureAudioContext(audioResult.sampleRate);
      if (turnId !== turnRequestIdRef.current) return;

      const buffer = context.createBuffer(
        1,
        audioResult.audio.length,
        audioResult.sampleRate,
      );
      buffer.copyToChannel(new Float32Array(audioResult.audio), 0);

      audioBufferRef.current = buffer;
      setLastAudioResult(audioResult);
      setLatestOriginalResponse(audioResult.originalText);
      setLatestNormalizedResponse(audioResult.normalizedText);
      setPlaybackDurationSec(buffer.duration);
      setFirstAudioMs(audioResult.firstAudioMs);
      setTotalSynthesisMs(audioResult.totalSynthesisMs);

      await startAudioPlayback(buffer);
    } catch (err) {
      if (turnId !== turnRequestIdRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Turn failed (conversation history preserved)");
    } finally {
      submittingRef.current = false;
      if (turnId === turnRequestIdRef.current) {
        setSubmittingTurn(false);
        setSynthesizing(false);
      }
    }
  }

  function cancelActiveOperation() {
    const wasInferring = (transcribing && !recording) || synthesizing;
    const wasRecording = recording;

    asrRequestIdRef.current++;
    turnRequestIdRef.current++;
    submittingRef.current = false;

    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    }
    stopMicrophoneStream();
    chunksRef.current = [];
    recorderRef.current = null;

    whisperRef.current?.cancel();
    ttsRef.current?.cancel();
    detachAndStopSource();

    setRecording(false);
    setTranscribing(false);
    setSubmittingTurn(false);
    setSynthesizing(false);
    setIsPlaying(false);
    setPlaybackPositionSec(0);

    if (wasInferring) {
      setStatus(
        "Cancellation requested — in-flight WASM inference cannot be interrupted mid-step, so its result will be suppressed.",
      );
    } else if (wasRecording) {
      setStatus("Recording cancelled");
    } else {
      setStatus("Operation cancelled");
    }
  }

  function getBadgeState(): {
    tone: StatusTone;
    label: string;
    pulse?: boolean;
    spinning?: boolean;
  } {
    if (loadingModels) {
      return { tone: "processing", label: "Loading models", spinning: true };
    }
    if (recording) {
      return { tone: "recording", label: "Recording", pulse: true };
    }
    if (transcribing) {
      return { tone: "processing", label: "Transcribing", spinning: true };
    }
    if (submittingTurn) {
      return { tone: "processing", label: "Querying agent", spinning: true };
    }
    if (synthesizing) {
      return { tone: "processing", label: "Synthesizing", spinning: true };
    }
    if (isPlaying) {
      return { tone: "ready", label: "Playing audio" };
    }
    if (error && !modelsReady) {
      return { tone: "error", label: "Load failed" };
    }
    if (modelsReady) {
      return { tone: "ready", label: "Engines ready" };
    }
    return { tone: "neutral", label: "Not loaded" };
  }

  const badge = getBadgeState();
  const hasActiveWork =
    recording || transcribing || submittingTurn || synthesizing || isPlaying;
  const hasPendingTranscript =
    Boolean(automaticTranscript) || Boolean(editableTranscript.trim());
  const canConfirmAndSend =
    modelsReady &&
    Boolean(editableTranscript.trim()) &&
    !recording &&
    !transcribing &&
    !submittingTurn &&
    !synthesizing;

  const progressPercent =
    playbackDurationSec > 0
      ? Math.min(100, (playbackPositionSec / playbackDurationSec) * 100)
      : 0;

  return (
    <section aria-labelledby="conversation-page-title">
      <header className="page-header">
        <div className="page-header-copy">
          <div className="page-eyebrow">Offline Voice Conversation</div>
          <h1 id="conversation-page-title" className="page-title">
            Voice Conversation
          </h1>
          <p className="page-description">
            Record a question, inspect and confirm the Whisper transcript, get a
            deterministic local agent reply, and hear it via SpeechT5.
          </p>
        </div>

        <div className="page-header-actions">
          <StatusBadge
            tone={badge.tone}
            label={badge.label}
            pulse={badge.pulse}
            spinning={badge.spinning}
          />
        </div>
      </header>

      <div className="engine-bar">
        <div className="engine-bar-info">
          <div
            className={`engine-icon-box${modelsReady ? " ready" : ""}`}
            aria-hidden="true"
          >
            <CpuIcon />
          </div>
          <div className="engine-bar-copy">
            <div className="engine-bar-title-row">
              <span className="engine-bar-title">
                Local Conversation Pipeline
              </span>
              <span className="meta-chip">
                Whisper: {whisperReady ? "ready" : "idle"}
              </span>
              <span className="meta-chip">
                SpeechT5: {ttsReady ? "ready" : "idle"}
              </span>
              <span className="meta-chip">MockAgentAdapter</span>
            </div>
            <p className="engine-bar-status" role="status" aria-live="polite">
              {status}
            </p>
          </div>
        </div>

        <button
          type="button"
          className={modelsReady ? "btn btn-secondary" : "btn btn-primary"}
          onClick={() => void loadModels()}
          disabled={loadingModels || modelsReady}
        >
          {loadingModels ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <span>Loading Engines...</span>
            </>
          ) : modelsReady ? (
            <>
              <CheckIcon />
              <span>Engines Ready</span>
            </>
          ) : (
            <span>Load Voice Engines</span>
          )}
        </button>
      </div>

      <div className="grid-2">
        <section className="card" aria-labelledby="conv-mic-heading">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 id="conv-mic-heading" className="card-title">
                1. Push-to-Talk Input
              </h2>
              <p className="card-subtitle">
                Capture speech locally and transcribe with Whisper
              </p>
            </div>
            {recording && <StatusBadge tone="recording" label="Live" pulse />}
          </div>

          <div className="card-body">
            <div
              className={`mic-stage${
                recording
                  ? " mic-stage--recording"
                  : transcribing
                    ? " mic-stage--processing"
                    : automaticTranscript
                      ? " mic-stage--completed"
                      : ""
              }`}
            >
              <div className="mic-visual-wrap">
                {recording && (
                  <span className="mic-pulse-ring" aria-hidden="true" />
                )}
                <div
                  className={`mic-circle${
                    recording
                      ? " mic-circle--recording"
                      : transcribing
                        ? " mic-circle--processing"
                        : modelsReady
                          ? " mic-circle--ready"
                          : ""
                  }`}
                >
                  {transcribing && !recording ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : (
                    <MicIcon width={22} height={22} />
                  )}
                </div>
              </div>

              <div className="mic-state-title">
                {!modelsReady
                  ? "Load Voice Engines to begin"
                  : recording
                    ? "Listening to microphone"
                    : transcribing
                      ? "Transcribing recording..."
                      : submittingTurn
                        ? "Waiting for agent response..."
                        : synthesizing
                          ? "Generating SpeechT5 audio..."
                          : "Ready for spoken question"}
              </div>

              <p className="mic-state-subtitle">
                {!modelsReady
                  ? "Loads Whisper ASR and SpeechT5 TTS locally."
                  : recording
                    ? "Click Stop Recording when finished speaking."
                    : "Try asking about PV-1024, Inverter 3 alarm 039, or BESS-07."}
              </p>

              {recording && (
                <div className="mic-timer" aria-label="Recording duration">
                  {formatSecondsClock(recordingSeconds)}
                </div>
              )}

              <div className="mic-controls">
                {!recording ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void startRecording()}
                    disabled={
                      !modelsReady ||
                      transcribing ||
                      submittingTurn ||
                      synthesizing
                    }
                  >
                    <MicIcon width={16} height={16} />
                    <span>Start Recording</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={stopRecording}
                    disabled={!recording}
                  >
                    <StopIcon />
                    <span>Stop Recording</span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={cancelActiveOperation}
                  disabled={!hasActiveWork}
                >
                  <XIcon width={15} height={15} />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="card" aria-labelledby="conv-confirm-heading">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 id="conv-confirm-heading" className="card-title">
                2. Transcript Review &amp; Confirmation
              </h2>
              <p className="card-subtitle">
                Nothing is sent to the agent until you confirm
              </p>
            </div>
            <span className="metric-inline">
              {asrLatencyMs !== null
                ? `ASR: ${asrLatencyMs.toFixed(0)} ms`
                : "ASR: —"}
            </span>
          </div>

          <div className="card-body">
            <div className="norm-block" style={{ marginBottom: "12px" }}>
              <div className="norm-block-label">
                <span>Automatic ASR Output (Read-only)</span>
              </div>
              <div className="norm-block-text">
                {automaticTranscript || (
                  <span className="transcript-empty">
                    No transcript recorded yet.
                  </span>
                )}
              </div>
            </div>

            <label
              htmlFor="conv-editable-transcript"
              className="norm-block-label"
              style={{ marginBottom: "6px" }}
            >
              <span>Confirmed / Editable Transcript</span>
            </label>
            <textarea
              id="conv-editable-transcript"
              className="transcript-textarea"
              rows={3}
              style={{ minHeight: "96px" }}
              value={editableTranscript}
              onChange={(event) => setEditableTranscript(event.target.value)}
              disabled={recording || transcribing || submittingTurn}
              placeholder="Record speech first, then edit or confirm the transcript here..."
            />

            <div className="tts-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={discardPendingTranscript}
                disabled={
                  !hasPendingTranscript ||
                  recording ||
                  transcribing ||
                  submittingTurn ||
                  synthesizing
                }
              >
                <RotateCcwIcon />
                <span>Discard &amp; Re-record</span>
              </button>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void confirmAndSend()}
                disabled={!canConfirmAndSend}
              >
                <CheckIcon />
                <span>
                  {submittingTurn ? "Sending..." : "Confirm and Send"}
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      <section
        className="card"
        style={{ marginTop: "20px" }}
        aria-labelledby="conv-history-heading"
      >
        <div className="card-header">
          <div className="card-header-title-group">
            <h2 id="conv-history-heading" className="card-title">
              3. Conversation History
            </h2>
            <p className="card-subtitle">
              Session {sessionId} · Chronological local turns
            </p>
          </div>
          <StatusBadge
            tone={messages.length > 0 ? "ready" : "neutral"}
            label={`${messages.length / 2} ${messages.length === 2 ? "turn" : "turns"}`}
          />
        </div>

        <div className="card-body">
          {messages.length === 0 ? (
            <div className="assistant-empty-history">
              <div className="assistant-empty-icon">
                <MessageSquareIcon />
              </div>
              <div className="mic-state-title">No conversation turns yet</div>
              <p className="mic-state-subtitle">
                Record a question, review the Whisper transcript, and click{" "}
                <strong>Confirm and Send</strong> to start this session.
              </p>
            </div>
          ) : (
            <div
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
              aria-live="polite"
            >
              {messages.map((msg) => (
                <article
                  key={msg.id}
                  className={
                    msg.role === "agent"
                      ? "norm-block norm-block--spoken"
                      : "norm-block"
                  }
                >
                  <div className="norm-block-label">
                    <span>
                      {msg.role === "user"
                        ? "User (Confirmed)"
                        : "SolYield Mock Agent"}
                    </span>
                    <span>{formatScenarioLabel(msg.scenario)}</span>
                  </div>
                  <p className="norm-block-text">{msg.text}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <section
        className="card"
        style={{ marginTop: "20px" }}
        aria-labelledby="conv-tts-heading"
      >
        <div className="card-header">
          <div className="card-header-title-group">
            <h2 id="conv-tts-heading" className="card-title">
              4. Agent Speech Synthesis &amp; Playback
            </h2>
            <p className="card-subtitle">
              Normalized spoken text and local SpeechT5 audio output
            </p>
          </div>
          {lastAudioResult && (
            <span className="meta-chip">
              {lastAudioResult.sampleRate} Hz mono
            </span>
          )}
        </div>

        <div className="card-body">
          <div className="grid-2" style={{ marginBottom: "16px" }}>
            <div className="norm-block">
              <div className="norm-block-label">
                <span>Original Agent Response</span>
              </div>
              <div className="norm-block-text">
                {latestOriginalResponse || (
                  <span className="transcript-empty">
                    No agent response yet.
                  </span>
                )}
              </div>
            </div>

            <div className="norm-block norm-block--spoken">
              <div className="norm-block-label">
                <span>Normalized Speech Text</span>
              </div>
              <div className="norm-block-text">
                {latestNormalizedResponse || (
                  <span className="transcript-empty">
                    Normalized speech text will appear here.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="player-shell">
            <div className="player-top">
              <div>
                <div className="player-track-title">
                  {lastAudioResult
                    ? "Latest Agent Response Audio"
                    : "No synthesized response audio yet"}
                </div>
                <div className="player-track-meta">
                  {lastAudioResult
                    ? `${lastAudioResult.audio.length.toLocaleString()} samples · ${playbackDurationSec.toFixed(2)}s`
                    : "Confirm a transcript to generate and play SpeechT5 audio"}
                </div>
              </div>

              <div className="player-secondary-actions">
                <button
                  type="button"
                  className="player-dark-btn"
                  onClick={playAudio}
                  disabled={!lastAudioResult || synthesizing || isPlaying}
                >
                  <PlayIcon width={14} height={14} />
                  <span>Play</span>
                </button>

                <button
                  type="button"
                  className="player-dark-btn"
                  onClick={replayAudio}
                  disabled={!lastAudioResult || synthesizing}
                >
                  <RotateCcwIcon width={14} height={14} />
                  <span>Replay</span>
                </button>

                <button
                  type="button"
                  className="player-dark-btn"
                  onClick={stopAudio}
                  disabled={!lastAudioResult || !isPlaying}
                >
                  <StopIcon width={13} height={13} />
                  <span>Stop</span>
                </button>
              </div>
            </div>

            <div className="player-controls-row">
              <VolumeIcon width={18} height={18} />
              <div className="player-progress-wrap">
                <div className="player-progress-bar" aria-hidden="true">
                  <div
                    className="player-progress-fill"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <div className="player-time-row">
                  <span>{formatSecondsClock(playbackPositionSec)}</span>
                  <span>{formatSecondsClock(playbackDurationSec)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="metrics-grid">
            <div className="metric-card">
              <div className="metric-label">First Audio Latency</div>
              <div className="metric-value">
                {firstAudioMs === null ? "—" : `${firstAudioMs.toFixed(0)} ms`}
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Total Synthesis Time</div>
              <div className="metric-value">
                {totalSynthesisMs === null
                  ? "—"
                  : `${totalSynthesisMs.toFixed(0)} ms`}
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Response Audio Duration</div>
              <div className="metric-value">
                {lastAudioResult === null
                  ? "—"
                  : `${(lastAudioResult.audio.length / lastAudioResult.sampleRate).toFixed(2)} s`}
              </div>
            </div>
          </div>
        </div>
      </section>

      {error && <ErrorBanner title="Conversation Error" message={error} />}
    </section>
  );
}
