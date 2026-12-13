
import { load_audio } from "@huggingface/transformers";

export const TARGET_SAMPLE_RATE = 16000;

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const MIN_AUDIO_DURATION_SEC = 0.3;
const MAX_AUDIO_DURATION_SEC = 120;
const SILENCE_RMS_THRESHOLD = 0.001;

export function validateAudioFile(file: File): void {
  if (file.size === 0) {
    throw new Error("The selected audio file is empty.");
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error("Audio file exceeds the 25 MB limit.");
  }

  if (file.type && !file.type.startsWith("audio/")) {
    throw new Error("Please select a valid audio file.");
  }
}

export function validateAudioData(audio: Float32Array): void {
  if (audio.length === 0) {
    throw new Error("Audio is empty.");
  }

  const duration = audio.length / TARGET_SAMPLE_RATE;

  if (duration < MIN_AUDIO_DURATION_SEC) {
    throw new Error("Audio is too short. Record at least 0.3 seconds.");
  }

  if (duration > MAX_AUDIO_DURATION_SEC) {
    throw new Error("Audio exceeds the 2-minute limit.");
  }

  let sumSquares = 0;

  for (const sample of audio) {
    if (!Number.isFinite(sample)) {
      throw new Error("Audio contains invalid samples.");
    }

    sumSquares += sample * sample;
  }

  const rms = Math.sqrt(sumSquares / audio.length);

  if (rms < SILENCE_RMS_THRESHOLD) {
    throw new Error("No speech detected. The audio appears silent.");
  }
}

export async function decodeAudioTo16kMono(
  file: File,
): Promise<Float32Array> {
  validateAudioFile(file);

  const url = URL.createObjectURL(file);

  try {
    const audio = await load_audio(url, TARGET_SAMPLE_RATE);

    if (!(audio instanceof Float32Array)) {
      throw new Error("Could not decode the audio file.");
    }

    validateAudioData(audio);
    return audio;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const decodeAudioFileTo16kMono = decodeAudioTo16kMono;
