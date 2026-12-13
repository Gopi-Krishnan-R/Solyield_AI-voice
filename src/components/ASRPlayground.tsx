
import { useEffect, useRef, useState } from "react";
import { WhisperEngine } from "../engines/WhisperEngine";
import { decodeAudioFileTo16kMono } from "../audio/audioUtils";

export default function ASRPlayground() {
  const engineRef = useRef<WhisperEngine | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const requestIdRef = useRef(0);

  const [loading, setLoading] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState("Model not loaded");
  const [automaticTranscript, setAutomaticTranscript] = useState("");
  const [editableTranscript, setEditableTranscript] = useState("");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [modelReady, setModelReady] = useState(false);

  function stopMicrophoneStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  useEffect(() => {
    return () => {
      requestIdRef.current++;
      recorderRef.current?.stop();
      stopMicrophoneStream();
      void engineRef.current?.dispose();
    };
  }, []);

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

  return (
    <main className="app">
      <h1>Speech to Text</h1>
      <p>Offline multilingual Whisper ASR</p>

      <section className="panel">
        <h2>1. Model</h2>
        <button onClick={loadModel} disabled={loading || modelReady}>
          {loading ? "Loading..." : modelReady ? "Model ready" : "Load Whisper"}
        </button>
        <p>Status: {status}</p>
      </section>

      <section className="panel">
        <h2>2. Audio input</h2>

        <input
          type="file"
          accept="audio/*"
          disabled={!modelReady || transcribing || recording}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
            event.target.value = "";
          }}
        />

        <div>
          <button
            onClick={() => void startRecording()}
            disabled={!modelReady || transcribing}
          >
            Start microphone
          </button>

          <button onClick={stopRecording} disabled={!recording}>
            Stop and transcribe
          </button>

          <button
            onClick={cancelCurrent}
            disabled={!recording && !transcribing}
          >
            Cancel
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>3. Automatic transcript</h2>
        <pre className="automatic-transcript">
          {automaticTranscript || "No transcription yet."}
        </pre>

        {latencyMs !== null && (
          <p>Inference latency: {latencyMs.toFixed(0)} ms</p>
        )}
      </section>

      <section className="panel">
        <h2>4. Editable transcript</h2>
        <textarea
          rows={6}
          value={editableTranscript}
          onChange={(event) => setEditableTranscript(event.target.value)}
          placeholder="Correct the transcript here..."
        />
      </section>

      {error && (
        <section className="error">
          <strong>Error</strong>
          <p>{error}</p>
        </section>
      )}
    </main>
  );
}
