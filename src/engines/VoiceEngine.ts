
export interface VoiceConfig {
  modelId?: string;
  dtype?: "fp32" | "fp16" | "q8" | "q4";
}

export interface TranscriptResult {
  text: string;
  latencyMs: number;
  audioDurationSec: number;
}

export interface AudioResult {
  audio: Float32Array;
  sampleRate: number;
  originalText: string;
  normalizedText: string;
  firstAudioMs: number;
  totalSynthesisMs: number;
}

export interface VoiceEngine {
  initialize(config: VoiceConfig): Promise<void>;

  transcribe(
    audio: Float32Array,
    sampleRate: number,
  ): Promise<TranscriptResult>;

  synthesize(
    text: string,
    options?: { speed?: number },
  ): Promise<AudioResult>;

  cancel(): void;
  dispose(): Promise<void>;
}
