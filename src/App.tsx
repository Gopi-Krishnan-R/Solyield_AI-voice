import { useState } from "react";
import "./App.css";
import AppShell, { type AppMode } from "./components/AppShell";
import ASRPlayground from "./components/ASRPlayground";
import TTSPlayground from "./components/TTSPlayground";
import VoiceAssistant from "./components/VoiceAssistant";

export default function App() {
  const [mode, setMode] = useState<AppMode>("asr");

  return (
    <AppShell mode={mode} onModeChange={setMode}>
      {mode === "asr" && <ASRPlayground />}
      {mode === "tts" && <TTSPlayground />}
      {mode === "assistant" && <VoiceAssistant />}
    </AppShell>
  );
}
