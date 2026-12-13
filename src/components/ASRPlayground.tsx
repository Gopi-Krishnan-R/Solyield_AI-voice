
import { useEffect, useRef, useState } from "react";
import { WhisperEngine } from "../engines/WhisperEngine";
import { decodeAudioFileTo16kMono } from "../audio/audioUtils";

export default function ASRPlayground() {
  const engineRef = useRef<WhisperEngine | null>(null);

  const [loading, setLoading] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [status, setStatus] = useState("Model not loaded");
  const [automaticTranscript, setAutomaticTranscript] = useState("");
  const [editableTranscript, setEditableTranscript] = useState("");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [modelReady, setModelReady] = useState(false);

  useEffect(() => {
    return () => {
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

  async function handleFile(file: File) {
    const engine = engineRef.current;

    if (!engine) {
      setError("Load the model first.");
      return;
    }

    setTranscribing(true);
    setError("");
    setAutomaticTranscript("");
    setEditableTranscript("");
    setLatencyMs(null);

    try {
      setStatus("Decoding audio...");
      const audio = await decodeAudioFileTo16kMono(file);

      setStatus("Transcribing...");
      const result = await engine.transcribe(audio, 16000);

      setAutomaticTranscript(result.text);
      setEditableTranscript(result.text);
      setLatencyMs(result.latencyMs);
      setStatus("Transcription complete");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Transcription failed");
    } finally {
      setTranscribing(false);
    }
  }

  return (
    <main className="app">
      <h1>SolYield Voice</h1>
      <p>ASR Playground — reusable Whisper engine</p>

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
          disabled={!modelReady || transcribing}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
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
          placeholder="The user can correct the transcript here..."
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
