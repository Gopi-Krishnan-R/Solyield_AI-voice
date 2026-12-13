
import { useEffect, useRef, useState } from "react";
import { SpeechT5Engine } from "../engines/SpeechT5Engine";

export default function TTSPlayground() {
  const engineRef = useRef<SpeechT5Engine | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  const [text, setText] = useState(
    "The battery energy storage system is operating at 85 percent state of charge."
  );
  const [loading, setLoading] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [status, setStatus] = useState("Model not loaded");
  const [firstAudioMs, setFirstAudioMs] = useState<number | null>(null);
  const [totalSynthesisMs, setTotalSynthesisMs] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      sourceRef.current?.stop();
      void engineRef.current?.dispose();
      void audioContextRef.current?.close();
    };
  }, []);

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

    sourceRef.current?.stop();

    try {
      const result = await engine.synthesize(text);
      downloadFloat32AsWav(result.audio, result.sampleRate);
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
      const context =
        audioContextRef.current ??
        new AudioContext({ sampleRate: result.sampleRate });

      audioContextRef.current = context;

      if (context.state === "suspended") {
        await context.resume();
      }

      const buffer = context.createBuffer(
        1,
        result.audio.length,
        result.sampleRate,
      );

      buffer.copyToChannel(new Float32Array(result.audio), 0);

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);

      sourceRef.current = source;
      source.onended = () => {
        if (sourceRef.current === source) {
          sourceRef.current = null;
          setStatus("Playback complete");
        }
      };

      setFirstAudioMs(result.firstAudioMs);
      setTotalSynthesisMs(result.totalSynthesisMs);
      setStatus("Playing generated speech");

      source.start();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("Synthesis failed");
    } finally {
      setSynthesizing(false);
    }
  }

  function downloadFloat32AsWav(samples: Float32Array, sampleRate: number, filename = "tts_diag.wav"): void {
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
    view.setUint16(20, 1, true);  // PCM format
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
        view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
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
    sourceRef.current?.stop();
    sourceRef.current = null;
    setStatus("Cancellation requested");
  }

  return (
    <main className="app">
      <h1>SolYield Voice</h1>
      <p>TTS Playground — local SpeechT5 inference</p>

      <section className="panel">
        <h2>1. Model</h2>
        <button onClick={loadModel} disabled={loading || modelReady}>
          {loading ? "Loading..." : modelReady ? "Model ready" : "Load SpeechT5"}
        </button>
        <p>Status: {status}</p>
      </section>

      <section className="panel">
        <h2>2. Input text</h2>
        <textarea
          rows={6}
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={synthesizing}
        />

        <button
          onClick={synthesize}
          disabled={!modelReady || synthesizing || !text.trim()}
        >
          {synthesizing ? "Synthesizing..." : "Generate speech"}
        </button>

        <button onClick={cancelSynthesis} disabled={!synthesizing}>
          Cancel
        </button>
      </section>

      <section className="panel">
        <h2>3. Performance</h2>
        <p>
          First audio:{" "}
          {firstAudioMs === null ? "—" : `${firstAudioMs.toFixed(0)} ms`}
        </p>
        <p>
          Total synthesis:{" "}
          {totalSynthesisMs === null
            ? "—"
            : `${totalSynthesisMs.toFixed(0)} ms`}
        </p>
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
