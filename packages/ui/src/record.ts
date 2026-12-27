/** As the speech module wants it. */
const RATE = 16_000;
/** After this it stops by itself: longer ones belong into a program for recordings. */
const LONGEST_S = 30 * 60;

export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The recording as 16 kHz in one channel, the way the service takes it. */
export async function samples(b: Blob): Promise<Uint8Array> {
  const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await b.arrayBuffer());
  const out = new Int16Array(a.length);
  const all = Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i));
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, all.reduce((n, c) => n + (c[i] ?? 0), 0) / all.length)) * 32767);
  return new Uint8Array(out.buffer);
}

/** Why the microphone stays off, in words for the person; null when it is something else. */
export function refused(e: unknown): string | null {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotFoundError') return 'An diesem Rechner ist kein Mikrofon.';
  if (name === 'NotAllowedError' || name === 'NotReadableError') return 'Windows gibt das Mikrofon nicht frei. Bitte in den Windows-Einstellungen unter „Datenschutz und Sicherheit“, „Mikrofon“ den Zugriff für Desktop-Apps einschalten. Vielleicht benutzt es auch gerade ein anderes Programm.';
  return null;
}

export interface Recording {
  /** Ends it: `done` gets the sound. */
  stop: () => void;
  /** Ends it, and nothing is kept. */
  drop: () => void;
}

/** Switches the microphone on. `beat` hears the seconds and how loud it is, ten times a second. */
export async function record(beat: (seconds: number, loud: number) => void, done: (sound: Blob) => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  try {
    return listen(stream, beat, done);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
}

function listen(stream: MediaStream, beat: (seconds: number, loud: number) => void, done: (sound: Blob) => void): Recording {
  const cx = new AudioContext();
  const ear = cx.createAnalyser();
  ear.fftSize = 1024;
  cx.createMediaStreamSource(stream).connect(ear);
  const wave = new Float32Array(ear.fftSize);
  const since = Date.now();
  const r = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 48_000 });
  const parts: Blob[] = [];
  let gone = false;
  const stop = (): void => {
    if (r.state === 'recording') r.stop();
  };
  const t = window.setInterval(() => {
    const s = (Date.now() - since) / 1000;
    ear.getFloatTimeDomainData(wave);
    beat(s, Math.min(1, Math.sqrt(wave.reduce((n, x) => n + x * x, 0) / wave.length) * 6));
    if (s >= LONGEST_S) stop();
  }, 100);
  r.ondataavailable = (e) => void parts.push(e.data);
  r.onstop = () => {
    clearInterval(t);
    stream.getTracks().forEach((x) => x.stop());
    void cx.close().catch(() => undefined);
    if (!gone) done(new Blob(parts, { type: 'audio/webm' }));
  };
  r.start(1000);
  return { stop, drop: () => ((gone = true), stop()) };
}
