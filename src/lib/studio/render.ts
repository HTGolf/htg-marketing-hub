import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import { draw, fps, frames, sizes, type Clip, type Project } from "./timeline";

const sampleRate = 48000;

async function soundtrack(input: Input | null, clip: Clip, signal: AbortSignal) {
  const length = (frames(clip) * sampleRate) / fps;
  const track = !clip.muted && input ? await input.getPrimaryAudioTrack() : null;
  if (!track) return new AudioBuffer({ numberOfChannels: 2, length, sampleRate });
  if (!(await track.canDecode()))
    throw new Error("This audio format cannot be decoded here. Mute this clip or convert the source.");
  const mix = new OfflineAudioContext(2, length, sampleRate);
  // Preserve the track's timing, including gaps and the portion of the first packet before the cut.
  for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(clip.start, clip.end)) {
    signal.throwIfAborted();
    const offset = timestamp - clip.start;
    if (-offset >= buffer.duration) continue;
    const node = mix.createBufferSource();
    node.buffer = buffer;
    node.connect(mix.destination);
    node.start(Math.max(0, offset), Math.max(0, -offset));
  }
  return mix.startRendering();
}

export async function render({ clips, ratio }: Project, signal: AbortSignal, progress: (percent: number) => void) {
  const [width, height] = sizes[ratio];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const bitrate = 6_000_000;
  const sound = clips.some((c) => !c.image && !c.muted);
  const mp4 =
    (await canEncodeVideo("avc", { width, height, bitrate })) &&
    (!sound || (await canEncodeAudio("aac", { sampleRate, numberOfChannels: 2 })));
  if (
    !mp4 &&
    (!(await canEncodeVideo("vp9", { width, height, bitrate })) ||
      (sound && !(await canEncodeAudio("opus", { sampleRate, numberOfChannels: 2 }))))
  )
    throw new Error("No compatible encoder. Try desktop Chrome or Edge over HTTPS.");
  const target = new BufferTarget();
  const output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target });
  const video = new CanvasSource(canvas, { codec: mp4 ? "avc" : "vp9", bitrate });
  output.addVideoTrack(video, { frameRate: fps });
  const audio = sound ? new AudioBufferSource({ codec: mp4 ? "aac" : "opus", bitrate: 128000 }) : null;
  if (audio) output.addAudioTrack(audio);
  let n = 0;
  const count = clips.reduce((sum, c) => sum + frames(c), 0);
  await output.start();
  try {
    for (const clip of clips) {
      signal.throwIfAborted();
      const input = clip.image ? null : new Input({ formats: ALL_FORMATS, source: new BlobSource(clip.file) });
      const url = clip.image ? URL.createObjectURL(clip.file) : null;
      try {
        const track = await input?.getPrimaryVideoTrack();
        if (input && (!track || !(await track.canDecode())))
          throw new Error("Cannot decode " + clip.file.name + ". Try H.264 MP4.");
        const image = new Image();
        if (url) {
          image.src = url;
          await image.decode();
        }
        const mixed = audio ? await soundtrack(input, clip, signal) : null;
        const first = (await track?.getFirstTimestamp()) ?? 0;
        const times = Array.from({ length: frames(clip) }, (_, i) => Math.max(first, clip.start + i / fps));
        const stream = track ? new CanvasSink(track, { poolSize: 3 }).canvasesAtTimestamps(times) : null;
        try {
          for (let i = 0; i < times.length; i++) {
            signal.throwIfAborted();
            const frame = stream ? (await stream.next()).value?.canvas : image;
            if (!frame) throw new Error("Missing video frame in " + clip.file.name);
            draw(canvas, frame, clip);
            await video.add(n / fps, 1 / fps);
            // Interleave audio with video so neither encoder runs far ahead.
            if (audio && mixed && i % fps === 0) {
              const start = (i * sampleRate) / fps;
              const length = Math.min(sampleRate, mixed.length - start);
              const chunk = new AudioBuffer({ length, numberOfChannels: 2, sampleRate });
              for (let ch = 0; ch < 2; ch++)
                chunk.getChannelData(ch).set(mixed.getChannelData(ch).subarray(start, start + length));
              await audio.add(chunk);
            }
            n++;
            if (n % 6 === 0) progress(Math.floor((n / count) * 100));
          }
        } finally {
          await stream?.return();
        }
      } finally {
        input?.dispose();
        if (url) URL.revokeObjectURL(url);
      }
    }
    await output.finalize();
    signal.throwIfAborted();
    const ext = mp4 ? "mp4" : "webm";
    return { ext, blob: new Blob([target.buffer!], { type: "video/" + ext }) };
  } catch (error) {
    if (output.state === "started") await output.cancel();
    throw error;
  }
}
