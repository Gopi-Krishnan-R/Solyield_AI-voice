import ErrorBanner from "./ErrorBanner";
import StatusBadge from "./StatusBadge";
import {
  MessageSquareIcon,
  MicIcon,
  PlayIcon,
  VolumeIcon,
  XIcon,
} from "./Icons";

export default function VoiceAssistant() {
  return (
    <section aria-labelledby="assistant-page-title">
      <header className="page-header">
        <div className="page-header-copy">
          <div className="page-eyebrow">Local Conversation Workflow</div>
          <h1 id="assistant-page-title" className="page-title">
            Voice Assistant
          </h1>
          <p className="page-description">
            Presentation shell for an end-to-end offline voice conversation loop
            combining Whisper ASR, a local AgentAdapter, and SpeechT5 synthesis.
          </p>
        </div>

        <div className="page-header-actions">
          <StatusBadge tone="warning" label="Awaiting AgentAdapter" />
        </div>
      </header>

      <ErrorBanner
        tone="warning"
        title="Missing Integration: AgentAdapter Not Found"
        message="This workspace currently provides WhisperEngine (ASR) and SpeechT5Engine (TTS), but no AgentAdapter or local conversation orchestrator exists in src/. Push-to-talk and conversation turns remain disabled until a local AgentAdapter is connected. No mock LLM or external network API is simulated."
      />

      <div
        className="pipeline-strip"
        style={{ marginTop: "20px" }}
        aria-label="Local voice assistant pipeline status"
      >
        <div className="pipeline-node">
          <div className="pipeline-node-head">
            <span className="pipeline-node-title">1. Speech Input</span>
            <StatusBadge tone="ready" label="Available" />
          </div>
          <p className="pipeline-node-desc">
            Local <code>WhisperEngine</code> ready for push-to-talk capture and
            recognized transcript generation.
          </p>
        </div>

        <div className="pipeline-node pipeline-node--missing">
          <div className="pipeline-node-head">
            <span className="pipeline-node-title">2. AgentAdapter</span>
            <StatusBadge tone="warning" label="Not Connected" />
          </div>
          <p className="pipeline-node-desc">
            Requires a local <code>AgentAdapter</code> module to accept
            confirmed user transcripts and emit local agent replies.
          </p>
        </div>

        <div className="pipeline-node">
          <div className="pipeline-node-head">
            <span className="pipeline-node-title">3. Speech Output</span>
            <StatusBadge tone="ready" label="Available" />
          </div>
          <p className="pipeline-node-desc">
            Local <code>SpeechT5Engine</code> and domain text normalizer ready
            for response audio playback.
          </p>
        </div>
      </div>

      <section className="card" aria-labelledby="assistant-history-heading">
        <div className="card-header">
          <div className="card-header-title-group">
            <h2 id="assistant-history-heading" className="card-title">
              Conversation History
            </h2>
            <p className="card-subtitle">
              Completed voice turns, recognized transcripts, and synthesized
              replies will appear here
            </p>
          </div>
          <StatusBadge tone="neutral" label="0 turns" />
        </div>

        <div className="card-body">
          <div className="assistant-empty-history">
            <div className="assistant-empty-icon">
              <MessageSquareIcon />
            </div>
            <div className="mic-state-title">
              No active conversation session
            </div>
            <p className="mic-state-subtitle" style={{ maxWidth: "54ch" }}>
              Connect a local <code>AgentAdapter</code> workflow to enable
              push-to-talk recording, transcript confirmation, response
              generation, and audio playback in this workspace.
            </p>
          </div>

          <div
            className="assistant-turn-slots"
            aria-label="Planned turn structure"
          >
            <div className="assistant-slot">
              <div className="assistant-slot-label">
                Recognized &amp; Confirmed Transcript
              </div>
              <p className="assistant-slot-placeholder">
                Will display Whisper transcription with optional user editing
                before dispatching to the local agent.
              </p>
            </div>

            <div className="assistant-slot">
              <div className="assistant-slot-label">
                Agent Response &amp; Audio Playback
              </div>
              <p className="assistant-slot-placeholder">
                Will display the local agent response text alongside normalized
                SpeechT5 audio playback controls.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        className="card"
        style={{ marginTop: "20px" }}
        aria-labelledby="assistant-controls-heading"
      >
        <div className="card-header">
          <div className="card-header-title-group">
            <h2 id="assistant-controls-heading" className="card-title">
              Turn Controls &amp; Transcript Confirmation
            </h2>
            <p className="card-subtitle">
              Disabled until AgentAdapter is wired into the conversation state
            </p>
          </div>
          <StatusBadge tone="neutral" label="Idle · Disconnected" />
        </div>

        <div className="card-body">
          <label htmlFor="assistant-confirm-input" className="sr-only">
            Transcript confirmation input (requires AgentAdapter)
          </label>
          <textarea
            id="assistant-confirm-input"
            className="transcript-textarea"
            rows={3}
            disabled
            value=""
            placeholder="Recognized transcript confirmation/editing will be available once AgentAdapter is connected..."
          />

          <div className="assistant-dock">
            <div className="tts-action-buttons">
              <button
                type="button"
                className="btn btn-primary"
                disabled
                aria-disabled="true"
              >
                <MicIcon width={16} height={16} />
                <span>Push to Talk</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                disabled
                aria-disabled="true"
              >
                <PlayIcon width={15} height={15} />
                <span>Play Last Response</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                disabled
                aria-disabled="true"
              >
                <XIcon width={15} height={15} />
                <span>Cancel Turn</span>
              </button>
            </div>

            <span className="metric-inline">
              <VolumeIcon
                width={14}
                height={14}
                style={{ verticalAlign: "text-bottom", marginRight: "6px" }}
              />
              Requires local AgentAdapter
            </span>
          </div>
        </div>
      </section>
    </section>
  );
}
