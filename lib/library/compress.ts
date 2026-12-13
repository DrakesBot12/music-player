// Общая библиотека лежит в облаке с местом на 1 ГБ, поэтому музыка без потерь (FLAC, WAV)
// туда уходит в AAC 320 кбит/с — в 3–4 раза меньше. Файлы на устройстве не меняются.
import { extOf } from "../storage/fs";

const LOSSLESS = ["flac", "wav"];
export const isLossless = (name: string) => LOSSLESS.includes(extOf(name));

const BITRATE = 320_000;

/** Сжать в m4a. null — не получилось или не стало меньше: тогда загружаем как есть. */
export async function toM4a(audio: Blob): Promise<Blob | null> {
  try {
    // Кодировщик весит больше мегабайта — грузим, только когда он нужен.
    const [mb, { registerAacEncoder }] = await Promise.all([import("mediabunny"), import("@mediabunny/aac-encoder")]);
    // Свой AAC у Chrome — не больше 192 кбит/с, а в Firefox его нет.
    if (!(await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 44100, bitrate: BITRATE }))) registerAacEncoder();

    const input = new mb.Input({ source: new mb.BlobSource(audio), formats: mb.ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    const target = new mb.BufferTarget();
    const job = await mb.Conversion.init({
      input,
      output: new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target }),
      video: { discard: true },
      audio: {
        codec: "aac",
        bitrate: BITRATE,
        forceTranscode: true,
        numberOfChannels: Math.min(2, track.numberOfChannels),
        sampleRate: track.sampleRate > 48000 ? 48000 : track.sampleRate,
      },
      showWarnings: false,
    });
    if (!job.isValid) return null;
    await job.execute();
    if (!target.buffer || target.buffer.byteLength >= audio.size) return null;
    return new Blob([target.buffer], { type: "audio/mp4" });
  } catch (e) {
    console.warn("Сжать трек не получилось, загружаем как есть", e);
    return null;
  }
}
