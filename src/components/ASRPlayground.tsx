import { useEffect, useRef, useState, type DragEvent } from "react";
import { WhisperEngine } from "../engines/WhisperEngine";
import { decodeAudioFileTo16kMono } from "../audio/audioUtils";
import StatusBadge, { type StatusTone } from "./StatusBadge";
import ErrorBanner from "./ErrorBanner";
import {
  CheckIcon,
  CopyIcon,
  CpuIcon,
  FileAudioIcon,
  MicIcon,
  RotateCcwIcon,
  StopIcon,
  UploadIcon,
  XIcon,
} from "./Icons";

function formatElapsedSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function countWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export default function ASRPlayground() {
  const engineRef = useRef<WhisperEngine | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const requestIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState("Model not loaded");
  const [automaticTranscript, setAutomaticTranscript] = useState("");
  const [editableTranscript, setEditableTranscript] = useState("");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [modelReady, setModelReady] = useState(false);

  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFileInfo, setSelectedFileInfo] = useState<{
    name: string;
    sizeBytes: number;
  } | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<"auto" | "edit" | null>(
    null,
  );

  function stopMicrophoneStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  useEffect(() => {
    const activeRequestRef = requestIdRef;
    return () => {
      activeRequestRef.current++;
      recorderRef.current?.stop();
      stopMicrophoneStream();
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      void engineRef.current?.dispose();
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

  async function loadModel() {
    if (engineRef.current || loading) return;

    setLoading(true);
    setError("");
    setStatus("Loading Whisper...");

    const engine = new WhisperEngine();

    try {
      await engine.initialize({ dtype: "q8" });
      engineRef.current = engine;
      setModelReady(true);
      setStatus("Model ready");
    } catch (err) {
      await engine.dispose();
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Model loading failed");
    } finally {
      setLoading(false);
    }
  }

  async function processFile(file: File, requestId: number) {
    const engine = engineRef.current;

    if (!engine) {
      setError("Load the model first.");
      setTranscribing(false);
      return;
    }

    setError("");
    setAutomaticTranscript("");
    setEditableTranscript("");
    setLatencyMs(null);

    try {
      setStatus("Validating and decoding audio...");
      const audio = await decodeAudioFileTo16kMono(file);

      if (requestId !== requestIdRef.current) return;

      setStatus("Transcribing...");
      const result = await engine.transcribe(audio, 16000);

      if (requestId !== requestIdRef.current) return;

      if (!result.text) {
        throw new Error("No speech was recognized in this audio.");
      }

      setAutomaticTranscript(result.text);
      setEditableTranscript(result.text);
      setLatencyMs(result.latencyMs);
      setStatus("Transcription complete");
    } catch (err) {
      if (requestId !== requestIdRef.current) return;

      setError(err instanceof Error ? err.message : String(err));
      setStatus("Transcription failed");
    } finally {
      setTranscribing(false);
    }
  }

  async function handleFile(file: File) {
    if (!modelReady || transcribing || recording) return;

    setSelectedFileInfo({ name: file.name, sizeBytes: file.size });
    const requestId = ++requestIdRef.current;
    setTranscribing(true);
    void processFile(file, requestId);
  }

  async function startRecording() {
    if (!modelReady || transcribing || recording) return;

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone recording is not supported by this browser.");
      return;
    }

    setError("");
    setAutomaticTranscript("");
    setEditableTranscript("");
    setLatencyMs(null);
    setSelectedFileInfo(null);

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
      const requestId = ++requestIdRef.current;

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

        if (requestId !== requestIdRef.current) return;

        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        chunksRef.current = [];

        const file = new File([blob], "microphone-recording.webm", {
          type: blob.type,
        });

        void processFile(file, requestId);
      };

      recorder.start();
      setRecordingSeconds(0);
      setTranscribing(true);
      setRecording(true);
      setStatus("Recording... Stop when finished.");
    } catch (err) {
      stopMicrophoneStream();
      setRecording(false);
      setTranscribing(false);
      setError(
        err instanceof Error
          ? err.message
          : "Could not access the microphone.",
      );
      setStatus("Microphone unavailable");
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;

    if (recorder?.state === "recording") {
      setStatus("Preparing recording...");
      recorder.stop();
    }
  }

  function cancelCurrent() {
    requestIdRef.current++;

    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
      stopMicrophoneStream();
      setRecording(false);
      setTranscribing(false);
      chunksRef.current = [];
      setStatus("Recording cancelled");
      return;
    }

    engineRef.current?.cancel();
    setStatus("Cancellation requested...");
  }

  async function copyTranscript(target: "auto" | "edit", textToCopy: string) {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedTarget(target);
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopiedTarget(null);
      }, 1800);
    } catch {
      setError("Could not copy transcript to clipboard.");
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (!modelReady || transcribing || recording) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  }

  function getBadgeState(): {
    tone: StatusTone;
    label: string;
    pulse?: boolean;
    spinning?: boolean;
  } {
    if (loading) {
      return { tone: "processing", label: "Loading Whisper", spinning: true };
    }
    if (recording) {
      return { tone: "recording", label: "Recording", pulse: true };
    }
    if (transcribing) {
      return { tone: "processing", label: "Transcribing", spinning: true };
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
  const inputDisabled = !modelReady || transcribing || recording;
  const isProcessing = transcribing && !recording;
  const isCompleted =
    modelReady && !recording && !transcribing && Boolean(automaticTranscript);

  const micStageClass = recording
    ? "mic-stage mic-stage--recording"
    : isProcessing
      ? "mic-stage mic-stage--processing"
      : isCompleted
        ? "mic-stage mic-stage--completed"
        : "mic-stage";

  return (
    <section aria-labelledby="asr-page-title">
      <header className="page-header">
        <div className="page-header-copy">
          <div className="page-eyebrow">Offline Speech Recognition</div>
          <h1 id="asr-page-title" className="page-title">
            Speech to Text
          </h1>
          <p className="page-description">
            Transcribe microphone recordings or local audio files using
            quantized Whisper running entirely on-device.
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
            className={`engine-icon-box${modelReady ? " ready" : ""}`}
            aria-hidden="true"
          >
            <CpuIcon />
          </div>
          <div className="engine-bar-copy">
            <div className="engine-bar-title-row">
              <span className="engine-bar-title">Whisper ASR Engine</span>
              <span className="meta-chip">whisper-base · q8</span>
              <span className="meta-chip">16 kHz mono</span>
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
              <span>Loading Whisper...</span>
            </>
          ) : modelReady ? (
            <>
              <CheckIcon />
              <span>Model Ready</span>
            </>
          ) : (
            <span>Load Whisper</span>
          )}
        </button>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 className="card-title">Microphone Capture</h2>
              <p className="card-subtitle">
                Record speech directly from your browser microphone
              </p>
            </div>
            {recording && (
              <StatusBadge tone="recording" label="Live" pulse />
            )}
          </div>

          <div className="card-body">
            <div className={micStageClass}>
              <div className="mic-visual-wrap">
                {recording && (
                  <span className="mic-pulse-ring" aria-hidden="true" />
                )}
                <div
                  className={`mic-circle${
                    recording
                      ? " mic-circle--recording"
                      : isProcessing
                        ? " mic-circle--processing"
                        : modelReady
                          ? " mic-circle--ready"
                          : ""
                  }`}
                >
                  {isProcessing ? (
                    <span className="spinner" aria-hidden="true" />
                  ) : (
                    <MicIcon width={22} height={22} />
                  )}
                </div>
              </div>

              <div className="mic-state-title">
                {!modelReady
                  ? "Load Whisper to enable microphone"
                  : recording
                    ? "Listening to microphone"
                    : isProcessing
                      ? "Processing audio"
                      : isCompleted
                        ? "Transcription complete"
                        : "Ready to record"}
              </div>

              <p className="mic-state-subtitle">
                {!modelReady
                  ? "Initialize the local model above before recording."
                  : recording
                    ? "Speak clearly, then stop to decode and transcribe."
                    : isProcessing
                      ? status
                      : isCompleted
                        ? "Start a new recording anytime to replace the current result."
                        : "Echo cancellation and noise suppression enabled."}
              </p>

              {recording && (
                <div className="mic-timer" aria-label="Recording duration">
                  {formatElapsedSeconds(recordingSeconds)}
                </div>
              )}

              <div className="mic-controls">
                {!recording ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void startRecording()}
                    disabled={!modelReady || transcribing}
                  >
                    <MicIcon width={16} height={16} />
                    <span>Start Microphone</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={stopRecording}
                    disabled={!recording}
                  >
                    <StopIcon />
                    <span>Stop &amp; Transcribe</span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={cancelCurrent}
                  disabled={!recording && !transcribing}
                >
                  <XIcon width={15} height={15} />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 className="card-title">Audio File Input</h2>
              <p className="card-subtitle">
                Upload a local recording for offline transcription
              </p>
            </div>
          </div>

          <div className="card-body">
            <div
              className={`dropzone${
                inputDisabled
                  ? " dropzone--disabled"
                  : isDragging
                    ? " dropzone--dragging dropzone--interactive"
                    : " dropzone--interactive"
              }`}
              onDragOver={(event) => {
                event.preventDefault();
                if (!inputDisabled) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => {
                if (!inputDisabled) fileInputRef.current?.click();
              }}
              role="button"
              tabIndex={inputDisabled ? -1 : 0}
              aria-disabled={inputDisabled}
              aria-label="Upload audio file for transcription"
              onKeyDown={(event) => {
                if (
                  !inputDisabled &&
                  (event.key === "Enter" || event.key === " ")
                ) {
                  event.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <input
                ref={fileInputRef}
                className="sr-only"
                type="file"
                accept="audio/*"
                disabled={inputDisabled}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                  event.target.value = "";
                }}
              />

              <div className="dropzone-icon">
                <UploadIcon />
              </div>

              <div className="dropzone-title">
                {!modelReady
                  ? "Model initialization required"
                  : isDragging
                    ? "Drop audio file to transcribe"
                    : "Drop an audio file here, or browse"}
              </div>

              <p className="dropzone-hint">
                Decoded locally to 16 kHz mono · Up to 25 MB and 2 minutes max
              </p>

              {selectedFileInfo && (
                <div className="dropzone-file-pill">
                  <FileAudioIcon />
                  <span className="dropzone-file-name">
                    {selectedFileInfo.name}
                  </span>
                  <span>{formatFileSize(selectedFileInfo.sizeBytes)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid-2 transcript-grid">
        <section className="card" aria-labelledby="asr-automatic-heading">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 id="asr-automatic-heading" className="card-title">
                Automatic Transcript
              </h2>
              <p className="card-subtitle">
                Raw immutable output returned directly by Whisper
              </p>
            </div>
            <StatusBadge tone="neutral" label="Read-only" />
          </div>

          <div className="card-body">
            <div
              className={`transcript-readonly${
                automaticTranscript ? "" : " transcript-empty"
              }`}
              aria-live="polite"
            >
              {automaticTranscript ||
                "No transcription yet. Record speech or upload an audio file to inspect the raw ASR output."}
            </div>
          </div>

          <div className="card-footer">
            <span className="metric-inline">
              {latencyMs !== null
                ? `Inference latency: ${latencyMs.toFixed(0)} ms`
                : "Inference latency: —"}
            </span>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void copyTranscript("auto", automaticTranscript)}
              disabled={!automaticTranscript}
            >
              {copiedTarget === "auto" ? <CheckIcon /> : <CopyIcon />}
              <span>{copiedTarget === "auto" ? "Copied" : "Copy Raw"}</span>
            </button>
          </div>
        </section>

        <section className="card" aria-labelledby="asr-editable-heading">
          <div className="card-header">
            <div className="card-header-title-group">
              <h2 id="asr-editable-heading" className="card-title">
                Editable Transcript
              </h2>
              <p className="card-subtitle">
                Review and correct recognized text without altering ASR output
              </p>
            </div>
            <StatusBadge tone="ready" label="Editable" />
          </div>

          <div className="card-body">
            <label htmlFor="asr-editable-textarea" className="sr-only">
              Editable transcript
            </label>
            <textarea
              id="asr-editable-textarea"
              className="transcript-textarea"
              rows={6}
              value={editableTranscript}
              onChange={(event) => setEditableTranscript(event.target.value)}
              placeholder="Correct the transcript here..."
            />
          </div>

          <div className="card-footer">
            <span className="metric-inline">
              {countWords(editableTranscript)} words ·{" "}
              {editableTranscript.length} chars
            </span>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setEditableTranscript(automaticTranscript)}
                disabled={
                  !automaticTranscript ||
                  editableTranscript === automaticTranscript
                }
              >
                <RotateCcwIcon />
                <span>Reset to ASR</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  void copyTranscript("edit", editableTranscript)
                }
                disabled={!editableTranscript}
              >
                {copiedTarget === "edit" ? <CheckIcon /> : <CopyIcon />}
                <span>
                  {copiedTarget === "edit" ? "Copied" : "Copy Transcript"}
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {error && <ErrorBanner title="Speech Recognition Error" message={error} />}
    </section>
  );
}
