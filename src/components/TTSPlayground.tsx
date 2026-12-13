import { useEffect, useRef, useState, type MouseEvent } from "react";
import { SpeechT5Engine } from "../engines/SpeechT5Engine";
import type { AudioResult } from "../engines/VoiceEngine";
import {
  normalizeTextForSpeech,
  splitIntoSpeechChunks,
} from "../domain/ttsNormalizer";
import StatusBadge, { type StatusTone } from "./StatusBadge";
import ErrorBanner from "./ErrorBanner";
import {
  CheckIcon,
  CpuIcon,
  DownloadIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  StopIcon,
  VolumeIcon,
  XIcon,
} from "./Icons";

const SAMPLE_PROMPTS: Array<{ label: string; text: string }> = [
  {
    label: "BESS Telemetry",
    text: "The battery energy storage system is operating at 85 percent state of charge.",
  },
  {
    label: "PV Inverter Fault",
    text: "PV-1024 reported alarm 039. DC bus voltage is -320 V DC. Do not restart before inspection.",
  },
  {
    label: "Yield Summary",
    text: "BESS-07 discharged 125.4 kWh at 2.5 kW, saving INR 12,500 at 85% SOC.",
  },
];

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function countWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export default function TTSPlayground() {
  const engineRef = useRef<SpeechT5Engine | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const playbackStartContextTimeRef = useRef(0);
  const playbackOffsetSecRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  const [text, setText] = useState(
    "The battery energy storage system is operating at 85 percent state of charge.",
  );
  const [loading, setLoading] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [status, setStatus] = useState("Model not loaded");
  const [firstAudioMs, setFirstAudioMs] = useState<number | null>(null);
  const [totalSynthesisMs, setTotalSynthesisMs] = useState<number | null>(null);
  const [error, setError] = useState("");

  const [lastResult, setLastResult] = useState<AudioResult | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackPositionSec, setPlaybackPositionSec] = useState(0);
  const [playbackDurationSec, setPlaybackDurationSec] = useState(0);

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
    return () => {
      stopPlaybackAnimation();
      const activeSource = sourceRef.current;
      if (activeSource) {
        activeSource.onended = null;
        try {
          activeSource.stop();
        } catch {
          // Ignore if source already stopped
        }
      }
      void engineRef.current?.dispose();
      void audioContextRef.current?.close();
    };
  }, []);

  async function ensureAudioContext(sampleRate: number): Promise<AudioContext> {
    const context =
      audioContextRef.current ?? new AudioContext({ sampleRate });
    audioContextRef.current = context;

    if (context.state === "suspended") {
      await context.resume();
    }

    return context;
  }

  async function startAudioPlayback(buffer: AudioBuffer, offsetSec: number) {
    const context = await ensureAudioContext(buffer.sampleRate);
    detachAndStopSource();

    const safeOffset = Math.max(0, Math.min(offsetSec, buffer.duration));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);

    sourceRef.current = source;
    playbackOffsetSecRef.current = safeOffset;
    playbackStartContextTimeRef.current = context.currentTime - safeOffset;

    source.onended = () => {
      if (sourceRef.current === source) {
        sourceRef.current = null;
        stopPlaybackAnimation();
        playbackOffsetSecRef.current = 0;
        setPlaybackPositionSec(0);
        setIsPlaying(false);
        setStatus("Playback complete");
      }
    };

    setIsPlaying(true);
    setPlaybackPositionSec(safeOffset);
    setStatus("Playing generated speech");
    source.start(0, safeOffset);

    const tick = () => {
      if (sourceRef.current !== source) return;
      const elapsed = context.currentTime - playbackStartContextTimeRef.current;
      const clamped = Math.max(0, Math.min(elapsed, buffer.duration));
      setPlaybackPositionSec(clamped);
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }

  function pausePlayback() {
    const context = audioContextRef.current;
    const buffer = audioBufferRef.current;
    if (!isPlaying || !context || !buffer) return;

    const elapsed = Math.max(
      0,
      Math.min(
        context.currentTime - playbackStartContextTimeRef.current,
        buffer.duration,
      ),
    );

    detachAndStopSource();
    playbackOffsetSecRef.current = elapsed;
    setPlaybackPositionSec(elapsed);
    setIsPlaying(false);
    setStatus("Playback paused");
  }

  function stopPlayback() {
    detachAndStopSource();
    playbackOffsetSecRef.current = 0;
    setPlaybackPositionSec(0);
    setIsPlaying(false);
    if (audioBufferRef.current) {
      setStatus("Playback stopped");
    }
  }

  function togglePlayPause() {
    const buffer = audioBufferRef.current;
    if (!buffer || synthesizing) return;

    if (isPlaying) {
      pausePlayback();
    } else {
      const startFrom =
        playbackOffsetSecRef.current >= buffer.duration
          ? 0
          : playbackOffsetSecRef.current;
      void startAudioPlayback(buffer, startFrom);
    }
  }

  function replayPlayback() {
    const buffer = audioBufferRef.current;
    if (!buffer || synthesizing) return;
    void startAudioPlayback(buffer, 0);
  }

  function handleProgressClick(event: MouseEvent<HTMLButtonElement>) {
    const buffer = audioBufferRef.current;
    if (!buffer || buffer.duration <= 0 || synthesizing) return;

    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / rect.width),
    );
    const targetSec = ratio * buffer.duration;

    if (isPlaying) {
      void startAudioPlayback(buffer, targetSec);
    } else {
      playbackOffsetSecRef.current = targetSec;
      setPlaybackPositionSec(targetSec);
    }
  }

  async function loadModel() {
    if (engineRef.current || loading) return;

    setLoading(true);
    setError("");
    setStatus("Loading SpeechT5 and HiFi-GAN...");

    const engine = new SpeechT5Engine();

    try {
      await engine.initialize({
        dtype: "fp32",
        localFilesOnly: false,
      });

      engineRef.current = engine;
      setModelReady(true);
      setStatus("SpeechT5 ready");
    } catch (err) {
      await engine.dispose();
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Model loading failed");
    } finally {
      setLoading(false);
    }
  }

  async function synthesize() {
    const engine = engineRef.current;

    if (!engine || !text.trim() || synthesizing) return;

    setSynthesizing(true);
    setError("");
    setFirstAudioMs(null);
    setTotalSynthesisMs(null);
    setStatus("Synthesizing speech...");

    detachAndStopSource();
    setIsPlaying(false);
    playbackOffsetSecRef.current = 0;
    setPlaybackPositionSec(0);

    try {
      const result = await engine.synthesize(text);
      const samples = result.audio;

      let min = Infinity;
      let max = -Infinity;
      let sumSquares = 0;
      let clipped = 0;
      let invalid = 0;

      for (const sample of samples) {
        if (!Number.isFinite(sample)) {
          invalid++;
          continue;
        }

        min = Math.min(min, sample);
        max = Math.max(max, sample);
        sumSquares += sample * sample;

        if (Math.abs(sample) >= 0.999) clipped++;
      }

      console.table({
        sampleRate: result.sampleRate,
        sampleCount: samples.length,
        durationSec: samples.length / result.sampleRate,
        min,
        max,
        rms: Math.sqrt(sumSquares / samples.length),
        clippedSamples: clipped,
        invalidSamples: invalid,
      });

      const context = await ensureAudioContext(result.sampleRate);

      const buffer = context.createBuffer(
        1,
        result.audio.length,
        result.sampleRate,
      );

      buffer.copyToChannel(new Float32Array(result.audio), 0);

      audioBufferRef.current = buffer;
      setLastResult(result);
      setPlaybackDurationSec(buffer.duration);
      setFirstAudioMs(result.firstAudioMs);
      setTotalSynthesisMs(result.totalSynthesisMs);

      await startAudioPlayback(buffer, 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Synthesis failed");
    } finally {
      setSynthesizing(false);
    }
  }

  function downloadFloat32AsWav(
    samples: Float32Array,
    sampleRate: number,
    filename = "tts_diag.wav",
  ): void {
    const numChannels = 1;
    const bytesPerSample = 2; // 16-bit PCM
    const dataByteLength = samples.length * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    const writeAscii = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeAscii(0, "RIFF");
    view.setUint32(4, 36 + dataByteLength, true);
    writeAscii(8, "WAVE");
    writeAscii(12, "fmt ");
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true); // bits per sample
    writeAscii(36, "data");
    view.setUint32(40, dataByteLength, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(
        offset,
        clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
        true,
      );
    }

    const blob = new Blob([buffer], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function cancelSynthesis() {
    engineRef.current?.cancel();
    detachAndStopSource();
    playbackOffsetSecRef.current = 0;
    setPlaybackPositionSec(0);
    setIsPlaying(false);
    setStatus("Cancellation requested");
  }

  function getBadgeState(): {
    tone: StatusTone;
    label: string;
    spinning?: boolean;
  } {
    if (loading) {
      return { tone: "processing", label: "Loading SpeechT5", spinning: true };
    }
    if (synthesizing) {
      return { tone: "processing", label: "Synthesizing", spinning: true };
    }
    if (isPlaying) {
      return { tone: "ready", label: "Playing audio" };
    }
    if (error && !modelReady) {
      return { tone: "error", label: "Load failed" };
    }
    if (modelReady) {
      return { tone: "ready", label: "Model ready" };
    }
    return { tone: "neutral", label: "Not loaded" };
  }

  const badge = getBadgeState();
  const trimmedInput = text.trim();
  const showingSynthesizedMatch =
    lastResult !== null && trimmedInput === lastResult.originalText;
  const displayedOriginalText = showingSynthesizedMatch
    ? lastResult.originalText
    : trimmedInput;
  const displayedNormalizedText = showingSynthesizedMatch
    ? lastResult.normalizedText
    : normalizeTextForSpeech(text);
  const speechChunks = splitIntoSpeechChunks(displayedNormalizedText);

  const progressPercent =
    playbackDurationSec > 0
      ? Math.min(100, (playbackPositionSec / playbackDurationSec) * 100)
      : 0;

  return (
    <section aria-labelledby="tts-page-title">
      <header className="page-header">
        <div className="page-header-copy">
          <div className="page-eyebrow">Offline Speech Synthesis</div>
          <h1 id="tts-page-title" className="page-title">
            Text to Speech
          </h1>
          <p className="page-description">
            Convert solar and technical English text into natural spoken audio
            using local SpeechT5 and HiFi-GAN synthesis.
          </p>
        </div>

        <div className="page-header-actions">
          <StatusBadge
            tone={badge.tone}
            label={badge.label}
            spinning={badge.spinning}
          />
        </div>
      </header>

      <div className="engine-bar">
        <div className="engine-bar-info">
          <div
            className={`engine-icon-box${modelReady ? " ready" : ""}`}
            aria-hidden="true"
          >
            <CpuIcon />
          </div>
          <div className="engine-bar-copy">
            <div className="engine-bar-title-row">
              <span className="engine-bar-title">
                SpeechT5 + HiFi-GAN Engine
              </span>
              <span className="meta-chip">speecht5_tts · fp32</span>
              <span className="meta-chip">16 kHz PCM</span>
            </div>
            <p className="engine-bar-status" role="status" aria-live="polite">
              {status}
            </p>
          </div>
        </div>

        <button
          type="button"
          className={modelReady ? "btn btn-secondary" : "btn btn-primary"}
          onClick={loadModel}
          disabled={loading || modelReady}
        >
          {loading ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <span>Loading SpeechT5...</span>
            </>
          ) : modelReady ? (
            <>
              <CheckIcon />
              <span>Model Ready</span>
            </>
          ) : (
            <span>Load SpeechT5</span>
          )}
        </button>
      </div>

      <div className="grid-2-weighted">
        <section className="card" aria-labelledby="tts-input-heading">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 id="tts-input-heading" className="card-title">
                Speech Script
              </h2>
              <p className="card-subtitle">
                Enter written text to normalize and synthesize locally
              </p>
            </div>
            <span className="metric-inline">
              {countWords(text)} words · {text.length} chars
            </span>
          </div>

          <div className="card-body">
            <div className="preset-row">
              <span className="preset-label">Samples:</span>
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  className="preset-chip"
                  onClick={() => setText(sample.text)}
                  disabled={synthesizing}
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <label htmlFor="tts-input-textarea" className="sr-only">
              Input text for speech synthesis
            </label>
            <textarea
              id="tts-input-textarea"
              className="transcript-textarea"
              rows={6}
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={synthesizing}
              placeholder="Enter text to synthesize..."
            />

            <div className="tts-actions">
              <span className="metric-inline">
                {speechChunks.length}{" "}
                {speechChunks.length === 1 ? "speech chunk" : "speech chunks"}
              </span>

              <div className="tts-action-buttons">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void synthesize()}
                  disabled={!modelReady || synthesizing || !text.trim()}
                >
                  {synthesizing ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Synthesizing...</span>
                    </>
                  ) : (
                    <>
                      <VolumeIcon width={16} height={16} />
                      <span>Generate Speech</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={cancelSynthesis}
                  disabled={!synthesizing}
                >
                  <XIcon width={15} height={15} />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="card" aria-labelledby="tts-normalization-heading">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 id="tts-normalization-heading" className="card-title">
                Text Normalization
              </h2>
              <p className="card-subtitle">
                How written values expand into unambiguous spoken phrasing
              </p>
            </div>
            <StatusBadge
              tone={showingSynthesizedMatch ? "ready" : "neutral"}
              label={showingSynthesizedMatch ? "Synthesized" : "Live Preview"}
            />
          </div>

          <div className="card-body">
            <div className="norm-comparison">
              <div className="norm-block">
                <div className="norm-block-label">
                  <span>Original Input Text</span>
                </div>
                <div className="norm-block-text">
                  {displayedOriginalText || (
                    <span className="transcript-empty">
                      No input text entered.
                    </span>
                  )}
                </div>
              </div>

              <div className="norm-arrow-divider" aria-hidden="true">
                <span className="norm-arrow-line" />
                <span>Normalized for SpeechT5</span>
                <span className="norm-arrow-line" />
              </div>

              <div className="norm-block norm-block--spoken">
                <div className="norm-block-label">
                  <span>Normalized Speech Text</span>
                  <span>
                    {speechChunks.length}{" "}
                    {speechChunks.length === 1 ? "chunk" : "chunks"}
                  </span>
                </div>
                <div className="norm-block-text">
                  {displayedNormalizedText || (
                    <span className="transcript-empty">
                      Normalized speech output will appear here.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section
        className="card"
        style={{ marginTop: "20px" }}
        aria-labelledby="tts-player-heading"
      >
        <div className="card-header">
          <div className="card-header-title-group">
            <h2 id="tts-player-heading" className="card-title">
              Audio Playback &amp; Performance
            </h2>
            <p className="card-subtitle">
              Real-time Web Audio playback and measured SpeechT5 synthesis
              latency
            </p>
          </div>
          {lastResult && (
            <span className="meta-chip">{lastResult.sampleRate} Hz mono</span>
          )}
        </div>

        <div className="card-body">
          <div className="player-shell">
            <div className="player-top">
              <div>
                <div className="player-track-title">
                  {lastResult
                    ? "Generated Speech Output"
                    : "No audio synthesized yet"}
                </div>
                <div className="player-track-meta">
                  {lastResult
                    ? `${lastResult.audio.length.toLocaleString()} samples · ${playbackDurationSec.toFixed(2)}s`
                    : "Load SpeechT5 and generate speech to enable playback"}
                </div>
              </div>

              <div className="player-secondary-actions">
                <button
                  type="button"
                  className="player-dark-btn"
                  onClick={stopPlayback}
                  disabled={!lastResult || (!isPlaying && playbackPositionSec === 0)}
                >
                  <StopIcon width={13} height={13} />
                  <span>Stop</span>
                </button>

                <button
                  type="button"
                  className="player-dark-btn"
                  onClick={replayPlayback}
                  disabled={!lastResult || synthesizing}
                >
                  <RotateCcwIcon width={14} height={14} />
                  <span>Replay</span>
                </button>

                <button
                  type="button"
                  className="player-dark-btn"
                  onClick={() => {
                    if (lastResult) {
                      downloadFloat32AsWav(
                        lastResult.audio,
                        lastResult.sampleRate,
                      );
                    }
                  }}
                  disabled={!lastResult}
                >
                  <DownloadIcon width={14} height={14} />
                  <span>Download WAV</span>
                </button>
              </div>
            </div>

            <div className="player-controls-row">
              <button
                type="button"
                className="player-play-btn"
                onClick={togglePlayPause}
                disabled={!lastResult || synthesizing}
                aria-label={isPlaying ? "Pause speech playback" : "Play speech"}
              >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
              </button>

              <div className="player-progress-wrap">
                <button
                  type="button"
                  className="player-progress-bar"
                  onClick={handleProgressClick}
                  disabled={!lastResult || synthesizing}
                  aria-label="Seek audio playback position"
                >
                  <div
                    className="player-progress-fill"
                    style={{ width: `${progressPercent}%` }}
                  />
                </button>

                <div className="player-time-row">
                  <span>{formatDuration(playbackPositionSec)}</span>
                  <span>{formatDuration(playbackDurationSec)}</span>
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
              <div className="metric-label">Generated Audio Duration</div>
              <div className="metric-value">
                {lastResult === null
                  ? "—"
                  : `${(lastResult.audio.length / lastResult.sampleRate).toFixed(2)} s`}
              </div>
            </div>
          </div>
        </div>
      </section>

      {error && <ErrorBanner title="Speech Synthesis Error" message={error} />}
    </section>
  );
}
