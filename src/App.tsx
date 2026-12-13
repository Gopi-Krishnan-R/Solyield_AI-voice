import { useState } from "react";
import "./App.css";
import AppShell, { type AppMode } from "./components/AppShell";
import ASRPlayground from "./components/ASRPlayground";
import ConversationPlayground from "./components/ConversationPlayground";
import TTSPlayground from "./components/TTSPlayground";

export default function App() {
  const [mode, setMode] = useState<AppMode>("conversation");

  return (
    <AppShell mode={mode} onModeChange={setMode}>
      {mode === "conversation" && <ConversationPlayground />}
      {mode === "asr" && <ASRPlayground />}
      {mode === "tts" && <TTSPlayground />}
    </AppShell>
  );
}
