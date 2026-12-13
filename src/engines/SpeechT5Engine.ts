import {
  env,
  AutoTokenizer,
  SpeechT5ForTextToSpeech,
  SpeechT5HifiGan,
  Tensor,
  type PreTrainedTokenizer,
} from "@huggingface/transformers";
import {
  normalizeTextForSpeech,
  splitIntoSpeechChunks,
} from "../domain/ttsNormalizer";
import type { AudioResult, VoiceConfig } from "./VoiceEngine";
// This application must load models from bundled local assets only.
env.localModelPath = "/models/";
env.allowLocalModels = true;
env.allowRemoteModels = false;
export interface SpeechT5Config extends VoiceConfig {
  vocoderModelId?: string;
  speakerEmbeddingsUrl?: string;
  localFilesOnly?: boolean;
}

const DEFAULT_TTS_MODEL = "Xenova/speecht5_tts";
const DEFAULT_VOCODER_MODEL = "Xenova/speecht5_hifigan";
const DEFAULT_SPEAKER_EMBEDDINGS_URL =
  "/models/speecht5_tts/speaker_embeddings.bin";
const OUTPUT_SAMPLE_RATE = 16000;
const INTER_CHUNK_PAUSE_SAMPLES = Math.round(OUTPUT_SAMPLE_RATE * 0.12);

type SpeechT5ModelInstance = {
  generate_speech: (
    inputIds: Tensor,
    speakerEmbeddings: Tensor,
    options: { vocoder: unknown },
  ) => Promise<{ waveform: { data: Float32Array } }>;
  dispose?: () => Promise<void>;
};

type HifiGanInstance = {
  dispose?: () => Promise<void>;
};

export class SpeechT5Engine {
  private tokenizer: PreTrainedTokenizer | null = null;
  private model: SpeechT5ModelInstance | null = null;
  private vocoder: HifiGanInstance | null = null;
  private speakerEmbeddings: Tensor | null = null;
  private cancelled = false;
  private isSynthesizing = false;

  get isInitialized(): boolean {
    return (
      this.tokenizer !== null &&
      this.model !== null &&
      this.vocoder !== null &&
      this.speakerEmbeddings !== null
    );
  }

  async initialize(config: SpeechT5Config = {}): Promise<void> {
    if (this.isInitialized) return;

    this.cancelled = false;

    const ttsModelId = config.modelId ?? DEFAULT_TTS_MODEL;
    const vocoderModelId = config.vocoderModelId ?? DEFAULT_VOCODER_MODEL;
    const embeddingsUrl =
      config.speakerEmbeddingsUrl ?? DEFAULT_SPEAKER_EMBEDDINGS_URL;
    const dtype = config.dtype ?? "q8";
    const localFilesOnly = config.localFilesOnly ?? false;

    const [tokenizer, model, vocoder, embeddingResponse] = await Promise.all([
      AutoTokenizer.from_pretrained(ttsModelId, {
        local_files_only: localFilesOnly,
      }),
      SpeechT5ForTextToSpeech.from_pretrained(ttsModelId, {
        dtype,
        local_files_only: localFilesOnly,
      }),
      SpeechT5HifiGan.from_pretrained(vocoderModelId, {
        dtype: "fp32",
        local_files_only: localFilesOnly,
      }),
      fetch(embeddingsUrl),
    ]);

    if (!embeddingResponse.ok) {
      throw new Error(
        `Failed to load speaker embeddings (${embeddingResponse.status} ${embeddingResponse.statusText}) from ${embeddingsUrl}`,
      );
    }

    const embeddingBuffer = await embeddingResponse.arrayBuffer();
    const embeddingArray = new Float32Array(embeddingBuffer);

    if (embeddingArray.length !== 512) {
      throw new Error(
        `Invalid speaker embedding length: expected 512 floats, got ${embeddingArray.length}.`,
      );
    }

    this.tokenizer = tokenizer;
    this.model = model as unknown as SpeechT5ModelInstance;
    this.vocoder = vocoder as unknown as HifiGanInstance;
    this.speakerEmbeddings = new Tensor("float32", embeddingArray, [1, 512]);
  }

  async synthesize(text: string): Promise<AudioResult> {
    if (
      !this.tokenizer ||
      !this.model ||
      !this.vocoder ||
      !this.speakerEmbeddings
    ) {
      throw new Error("SpeechT5Engine is not initialized.");
    }

    const originalText = text.trim();
    if (!originalText) {
      throw new Error("Input text is empty.");
    }

    if (this.isSynthesizing) {
    throw new Error("Speech synthesis is already in progress.");
    }

    this.cancelled = false;
    this.isSynthesizing = true;

    const normalizedText = normalizeTextForSpeech(originalText);
    if (!normalizedText) {
      this.isSynthesizing = false;
      throw new Error("Normalized speech text is empty.");
    }

    const chunks = splitIntoSpeechChunks(normalizedText);
    const audioParts: Float32Array[] = [];
    const start = performance.now();
    let firstAudioMs = 0;

    try {
      for (let i = 0; i < chunks.length; i++) {
        if (this.cancelled) {
          throw new Error("Speech synthesis cancelled.");
        }

        const tokenized = this.tokenizer(chunks[i]);
        const { waveform } = await this.model.generate_speech(
          tokenized.input_ids,
          this.speakerEmbeddings,
          { vocoder: this.vocoder },
        );

        if (this.cancelled) {
          throw new Error("Speech synthesis cancelled.");
        }

        audioParts.push(new Float32Array(waveform.data));

        if (i === 0) {
          firstAudioMs = performance.now() - start;
        }
      }

      const totalSynthesisMs = performance.now() - start;
      const mergedAudio = this.mergeAudioChunks(audioParts);

      return {
        audio: mergedAudio,
        sampleRate: OUTPUT_SAMPLE_RATE,
        originalText,
        normalizedText,
        firstAudioMs,
        totalSynthesisMs,
      };
    } finally {
      this.isSynthesizing = false;
    }
  }

  cancel(): void {
    this.cancelled = true;
  }

  async dispose(): Promise<void> {
    this.cancel();
    await this.model?.dispose?.();
    await this.vocoder?.dispose?.();
    this.tokenizer = null;
    this.model = null;
    this.vocoder = null;
    this.speakerEmbeddings = null;
  }

  private mergeAudioChunks(parts: Float32Array[]): Float32Array {
    if (parts.length === 0) return new Float32Array(0);
    if (parts.length === 1) return parts[0];

    const pauseSamples = (parts.length - 1) * INTER_CHUNK_PAUSE_SAMPLES;
    const totalSamples =
      parts.reduce((sum, part) => sum + part.length, 0) + pauseSamples;

    const combined = new Float32Array(totalSamples);
    let offset = 0;

    for (let i = 0; i < parts.length; i++) {
      combined.set(parts[i], offset);
      offset += parts[i].length;
      if (i < parts.length - 1) {
        offset += INTER_CHUNK_PAUSE_SAMPLES;
      }
    }

    return combined;
  }
}
