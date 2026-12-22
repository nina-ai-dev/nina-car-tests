// audio.mjs: the voice tests' tools. A recording given to Chromium as its microphone (its fake capture device: the page's
// real getUserMedia, her AudioWorklet, her socket: nothing of hers replaced), and the sound compared with what reached
// her panel.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const AUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "audio");

// test.use(mic("speech/hey-nina-what-time-slt.wav")): each test runs in a browser of its own whose microphone plays the
// recording once (from when a page opens it), the microphone allowed (nina.mjs: micFile)
export const mic = (file) => ({ micFile: file });
export const micArgs = (file) => ["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
  `--use-file-for-fake-audio-capture=${path.isAbsolute(file) ? file : path.join(AUDIO, file)}%noloop`, "--autoplay-policy=no-user-gesture-required"];

// a 16-bit PCM WAV's samples (its first channel) and rate
export function readWav(file) {
  const b = fs.readFileSync(path.isAbsolute(file) ? file : path.join(AUDIO, file));
  let off = 12, fmt = null;
  while (off + 8 <= b.length) {
    const id = b.toString("ascii", off, off + 4), n = b.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { ch: b.readUInt16LE(off + 10), rate: b.readUInt32LE(off + 12), bits: b.readUInt16LE(off + 22) };
    if (id === "data") {
      if (!fmt || fmt.bits !== 16) throw new Error(`${file}: not 16-bit PCM`);
      const all = new Int16Array(b.buffer.slice(b.byteOffset + off + 8, b.byteOffset + off + 8 + n));
      return { rate: fmt.rate, pcm: fmt.ch === 1 ? all : all.filter((_, i) => i % fmt.ch === 0) };
    }
    off += 8 + n + (n & 1);
  }
  throw new Error(`${file}: no data`);
}

// s16le bytes (a Buffer) as samples
export const samples = (buf) => new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.length & ~1)));

// the level in windows of ms milliseconds (RMS)
export function envelope(pcm, rate, ms = 20) {
  const n = Math.round((rate * ms) / 1000), out = [];
  for (let i = 0; i + n <= pcm.length; i += n) {
    let s = 0;
    for (let k = i; k < i + n; k++) s += pcm[k] * pcm[k];
    out.push(Math.sqrt(s / n));
  }
  return out;
}

// how alike two envelopes are: the best normalized correlation of a (the recording) within b (what arrived), over the
// shifts of a in b (the device starts playing it at some moment after the capture opens); and that shift, in windows
export function likeness(a, b) {
  const z = (x) => { const m = x.reduce((s, v) => s + v, 0) / x.length; const d = Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0)) || 1; return x.map((v) => (v - m) / d); };
  const za = z(a);
  let best = { r: -1, shift: 0 };
  for (let sh = 0; sh + a.length <= b.length; sh++) {
    const zb = z(b.slice(sh, sh + a.length));
    let r = 0;
    for (let i = 0; i < a.length; i++) r += za[i] * zb[i];
    if (r > best.r) best = { r, shift: sh };
  }
  return best;
}

// a tone as her voice would come down (s16le mono 24 kHz)
export function tone(seconds = 0.5, hz = 440, rate = 24000) {
  const n = Math.round(seconds * rate), pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) pcm[i] = Math.round(8000 * Math.sin((2 * Math.PI * hz * i) / rate));
  return pcm;
}
