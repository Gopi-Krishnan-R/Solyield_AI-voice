
import { load_audio } from "@huggingface/transformers";

export const TARGET_SAMPLE_RATE = 16000;

export async function decodeAudioFileTo16kMono(
  file: File,
): Promise<Float32Array> {
  const url = URL.createObjectURL(file);

  try {
    const audio = await load_audio(url, TARGET_SAMPLE_RATE);

    if (!(audio instanceof Float32Array) || audio.length === 0) {
      throw new Error("Could not decode audio or audio is empty.");
    }

    return audio;
  } finally {
    URL.revokeObjectURL(url);
  }
}
