
import { pipeline } from "@huggingface/transformers";
import type {
  VoiceConfig,
  TranscriptResult,
} from "./VoiceEngine";

const DEFAULT_MODEL = "onnx-community/whisper-base.en";

type ASRPipeline = (
  audio: Float32Array,
) => Promise<{ text: string }>;

export class WhisperEngine {
  private transcriber: ASRPipeline | null = null;
  private cancelled = false;

  async initialize(config: VoiceConfig = {}): Promise<void> {
    if (this.transcriber) return;

    this.cancelled = false;

    const model = await pipeline(
      "automatic-speech-recognition",
      config.modelId ?? DEFAULT_MODEL,
      {
        dtype: config.dtype ?? "q8",
      },
    );

    this.transcriber = model as unknown as ASRPipeline;
  }

  async transcribe(
    audio: Float32Array,
    sampleRate: number,
  ): Promise<TranscriptResult> {
    if (!this.transcriber) {
      throw new Error("WhisperEngine is not initialized.");
    }

    if (sampleRate !== 16000) {
      throw new Error(
        `Expected 16000 Hz audio, received ${sampleRate} Hz.`,
      );
    }

    if (audio.length === 0) {
      throw new Error("Audio is empty.");
    }

    this.cancelled = false;

    const start = performance.now();
    const result = await this.transcriber(audio);
    const latencyMs = performance.now() - start;

    if (this.cancelled) {
      throw new Error("Transcription cancelled.");
    }

    return {
      text: result.text.trim(),
      latencyMs,
      audioDurationSec: audio.length / sampleRate,
    };
  }

  cancel(): void {
    // The current pipeline wrapper cannot interrupt an in-flight
    // ONNX inference call. It suppresses its result instead.
    this.cancelled = true;
  }

  async dispose(): Promise<void> {
    this.cancelled = true;
    this.transcriber = null;
  }
}
