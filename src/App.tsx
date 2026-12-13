
import { useState } from "react";
import ASRPlayground from "./components/ASRPlayground";
import TTSPlayground from "./components/TTSPlayground";

type Mode = "asr" | "tts";

export default function App() {
  const [mode, setMode] = useState<Mode>("asr");

  return (
    <main>
      <header>
        <h1>SolYield Voice</h1>
        <p>Offline speech recognition and synthesis</p>

        <nav aria-label="Voice tools">
          <button
            type="button"
            onClick={() => setMode("asr")}
            aria-pressed={mode === "asr"}
          >
            Speech to Text
          </button>

          <button
            type="button"
            onClick={() => setMode("tts")}
            aria-pressed={mode === "tts"}
          >
            Text to Speech
          </button>
        </nav>
      </header>

      {mode === "asr" ? <ASRPlayground /> : <TTSPlayground />}
    </main>
  );
}
