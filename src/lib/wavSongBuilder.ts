import { SongMood } from './elisaSinging';

export interface RenderedSongMix {
  wavBlob: Blob;
  wavUrl: string;
  durationSec: number;
  amplitudeEnvelope: Float32Array;
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = length * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(wavBuffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c += 1) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      const sample = Math.max(-1, Math.min(1, channels[c][i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function createOfflineReverbImpulse(
  ctx: OfflineAudioContext,
  durationSec = 1.25,
  decay = 2.4
): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    let seed = ch === 0 ? 137 : 293;
    for (let i = 0; i < len; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      data[i] = white * Math.pow(1 - i / len, decay) * 0.55;
    }
  }
  return impulse;
}

/**
 * Renders the AI singing vocal combined with stereo multi-instrument accompaniment
 * (Strings, Flute, Sitar Pluck, Warm Bass, Tabla/Drums + Concert Plate Reverb)
 * into a downloadable, pitch-preservable 16-bit PCM Stereo WAV Blob.
 */
export async function buildMasterSongWavMix(params: {
  vocalAudioBase64: string;
  notes: number[];
  stepMs: number;
  mood: SongMood;
}): Promise<RenderedSongMix> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  if (!AudioCtx || !OfflineCtx) {
    throw new Error('Web Audio rendering is not supported on this browser.');
  }

  const decodeCtx = new AudioCtx();
  let decodedVocal: AudioBuffer;
  try {
    decodedVocal = await decodeCtx.decodeAudioData(
      decodeBase64ToArrayBuffer(params.vocalAudioBase64)
    );
  } finally {
    void decodeCtx.close().catch(() => {});
  }

  const sampleRate = 44100;
  const introSec = 0.7;
  const outroSec = 1.1;
  const vocalDur = Math.max(2, decodedVocal.duration);
  const totalSec = introSec + vocalDur + outroSec;
  const totalSamples = Math.ceil(totalSec * sampleRate);

  const offline = new OfflineCtx(2, totalSamples, sampleRate);
  const notes = params.notes.length > 0 ? params.notes : [293.66, 329.63, 392.0, 440.0];
  const stepSec = Math.max(0.28, (params.stepMs || 430) / 1000);

  const masterGain = offline.createGain();
  masterGain.gain.setValueAtTime(0.92, 0);
  masterGain.connect(offline.destination);

  // Concert Plate Reverb
  const reverb = offline.createConvolver();
  reverb.buffer = createOfflineReverbImpulse(offline, 1.25, 2.5);
  const reverbOut = offline.createGain();
  reverbOut.gain.setValueAtTime(0.28, 0);
  reverb.connect(reverbOut);
  reverbOut.connect(masterGain);

  // 1. Singing Vocal Chain (Melodic Detune Contour + 5.5Hz Vibrato + Presence EQ + Compressor + Chorus)
  const vocalBus = offline.createGain();
  vocalBus.gain.setValueAtTime(1.18, 0);

  const vocalHp = offline.createBiquadFilter();
  vocalHp.type = 'highpass';
  vocalHp.frequency.setValueAtTime(85, 0);

  const vocalPresence = offline.createBiquadFilter();
  vocalPresence.type = 'peaking';
  vocalPresence.frequency.setValueAtTime(2800, 0);
  vocalPresence.Q.setValueAtTime(1.1, 0);
  vocalPresence.gain.setValueAtTime(4.0, 0);

  const vocalComp = offline.createDynamicsCompressor();
  vocalComp.threshold.setValueAtTime(-18, 0);
  vocalComp.ratio.setValueAtTime(3.6, 0);

  const chorusDelay = offline.createDelay(0.1);
  chorusDelay.delayTime.setValueAtTime(0.017, 0);
  const chorusGain = offline.createGain();
  chorusGain.gain.setValueAtTime(0.22, 0);

  const vocalReverbSend = offline.createGain();
  vocalReverbSend.gain.setValueAtTime(0.4, 0);

  vocalBus.connect(vocalHp);
  vocalHp.connect(vocalPresence);
  vocalPresence.connect(vocalComp);
  vocalComp.connect(masterGain);
  vocalComp.connect(chorusDelay);
  chorusDelay.connect(chorusGain);
  chorusGain.connect(masterGain);
  vocalComp.connect(vocalReverbSend);
  vocalReverbSend.connect(reverb);

  const vocalSrc = offline.createBufferSource();
  vocalSrc.buffer = decodedVocal;

  const sortedNotes = [...notes].sort((a, b) => a - b);
  const centerNote = sortedNotes[Math.floor(sortedNotes.length / 2)] || 329.63;
  const contourStep = Math.max(0.32, Math.min(0.65, stepSec));

  vocalSrc.detune.setValueAtTime(0, introSec);
  for (let t = 0, idx = 0; t < vocalDur; t += contourStep, idx += 1) {
    const targetFreq = notes[idx % notes.length] ?? centerNote;
    const rawCents = 1200 * Math.log2(targetFreq / centerNote);
    const subtleCents = Math.max(-36, Math.min(42, rawCents * 0.14));
    vocalSrc.detune.linearRampToValueAtTime(subtleCents, introSec + t);
  }

  const vibrato = offline.createOscillator();
  const vibratoDepth = offline.createGain();
  vibrato.frequency.setValueAtTime(params.mood === 'lullaby' ? 4.8 : 5.3, introSec);
  vibratoDepth.gain.setValueAtTime(8, introSec);
  vibrato.connect(vibratoDepth);
  vibratoDepth.connect(vocalSrc.detune);

  vocalSrc.connect(vocalBus);
  vocalSrc.start(introSec);
  vibrato.start(introSec);
  vibrato.stop(introSec + vocalDur);

  // 2. Orchestra Backing Track
  const orchGain = offline.createGain();
  orchGain.gain.setValueAtTime(0.56, 0);
  orchGain.gain.setTargetAtTime(0.44, introSec, 0.25);
  orchGain.gain.setTargetAtTime(0.6, introSec + vocalDur, 0.25);
  orchGain.gain.linearRampToValueAtTime(0.0001, totalSec);
  orchGain.connect(masterGain);

  const orchReverbSend = offline.createGain();
  orchReverbSend.gain.setValueAtTime(0.22, 0);
  orchGain.connect(orchReverbSend);
  orchReverbSend.connect(reverb);

  // Warm String Pad
  const rootFreq = (notes[0] ?? 261.63) * 0.5;
  const padFilter = offline.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.setValueAtTime(920, 0);
  const padGain = offline.createGain();
  padGain.gain.setValueAtTime(0.0001, 0);
  padGain.gain.exponentialRampToValueAtTime(0.048, 0.4);
  padGain.gain.setValueAtTime(0.048, totalSec - 0.6);
  padGain.gain.exponentialRampToValueAtTime(0.0001, totalSec);

  const padA = offline.createOscillator();
  const padB = offline.createOscillator();
  const padC = offline.createOscillator();
  padA.type = 'sawtooth';
  padB.type = 'triangle';
  padC.type = 'sine';
  padA.frequency.setValueAtTime(rootFreq, 0);
  padB.frequency.setValueAtTime(rootFreq * 1.498, 0);
  padC.frequency.setValueAtTime(rootFreq * 2.004, 0);

  padA.connect(padFilter);
  padB.connect(padFilter);
  padC.connect(padFilter);
  padFilter.connect(padGain);
  padGain.connect(orchGain);

  padA.start(0);
  padB.start(0);
  padC.start(0);
  padA.stop(totalSec);
  padB.stop(totalSec);
  padC.stop(totalSec);

  // Beat-synced Bansuri Flute, Sitar Pluck, Bass, and Tabla/Percussion
  const totalBeats = Math.floor((totalSec - 0.25) / stepSec);
  for (let beat = 0; beat < totalBeats; beat += 1) {
    const now = beat * stepSec;
    const freq = notes[beat % notes.length] ?? 329.63;
    const prevFreq = notes[(beat - 1 + notes.length) % notes.length] ?? freq;

    if (beat % 4 === 0) {
      const chordRoot = freq * 0.5;
      padA.frequency.setValueAtTime(chordRoot, now);
      padB.frequency.setValueAtTime(chordRoot * 1.498, now);
      padC.frequency.setValueAtTime(chordRoot * 2.004, now);
    }

    // Flute
    const flute = offline.createOscillator();
    const fluteGain = offline.createGain();
    flute.type = 'sine';
    flute.frequency.setValueAtTime(prevFreq * 0.985, now);
    flute.frequency.exponentialRampToValueAtTime(freq, now + 0.06);
    fluteGain.gain.setValueAtTime(0.0001, now);
    fluteGain.gain.exponentialRampToValueAtTime(0.052, now + 0.05);
    fluteGain.gain.exponentialRampToValueAtTime(0.0001, now + stepSec);
    flute.connect(fluteGain);
    fluteGain.connect(orchGain);
    flute.start(now);
    flute.stop(now + stepSec + 0.02);

    // Sitar + Bass on even beats
    if (beat % 2 === 0) {
      const sitar = offline.createOscillator();
      const sitarFilter = offline.createBiquadFilter();
      const sitarGain = offline.createGain();
      sitar.type = 'sawtooth';
      sitar.frequency.setValueAtTime(freq * 1.5, now);
      sitarFilter.type = 'lowpass';
      sitarFilter.frequency.setValueAtTime(2200, now);
      sitarFilter.frequency.exponentialRampToValueAtTime(520, now + 0.22);
      sitarGain.gain.setValueAtTime(0.0001, now);
      sitarGain.gain.exponentialRampToValueAtTime(0.032, now + 0.015);
      sitarGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      sitar.connect(sitarFilter);
      sitarFilter.connect(sitarGain);
      sitarGain.connect(orchGain);
      sitar.start(now);
      sitar.stop(now + 0.27);

      const bass = offline.createOscillator();
      const bassGain = offline.createGain();
      bass.type = 'sine';
      bass.frequency.setValueAtTime(freq * 0.5, now);
      const bassDur = Math.min(0.85, stepSec * 1.75);
      bassGain.gain.setValueAtTime(0.0001, now);
      bassGain.gain.exponentialRampToValueAtTime(0.064, now + 0.05);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, now + bassDur);
      bass.connect(bassGain);
      bassGain.connect(orchGain);
      bass.start(now);
      bass.stop(now + bassDur + 0.02);
    }

    // Tabla / Percussion
    const drum = offline.createOscillator();
    const drumGain = offline.createGain();
    drum.type = 'triangle';
    if (beat % 2 === 0) {
      drum.frequency.setValueAtTime(126, now);
      drum.frequency.exponentialRampToValueAtTime(50, now + 0.12);
      drumGain.gain.setValueAtTime(0.0001, now);
      drumGain.gain.exponentialRampToValueAtTime(0.082, now + 0.012);
      drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    } else {
      drum.frequency.setValueAtTime(520, now);
      drum.frequency.exponentialRampToValueAtTime(240, now + 0.075);
      drumGain.gain.setValueAtTime(0.0001, now);
      drumGain.gain.exponentialRampToValueAtTime(0.038, now + 0.008);
      drumGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    }
    drum.connect(drumGain);
    drumGain.connect(orchGain);
    drum.start(now);
    drum.stop(now + 0.16);
  }

  const renderedBuffer = await offline.startRendering();
  const wavBlob = encodeAudioBufferToWavBlob(renderedBuffer);
  const wavUrl = URL.createObjectURL(wavBlob);

  // Pre-compute 20Hz vocal amplitude envelope from decodedVocal for pitch-preserving HTML5 <audio> lip sync
  const envRate = 20;
  const envLen = Math.max(1, Math.ceil(renderedBuffer.duration * envRate));
  const env = new Float32Array(envLen);
  const vocalCh = decodedVocal.getChannelData(0);
  const vSr = decodedVocal.sampleRate;
  for (let frame = 0; frame < envLen; frame += 1) {
    const timeSec = frame / envRate - introSec;
    if (timeSec < 0 || timeSec >= vocalDur) {
      env[frame] = 0;
      continue;
    }
    const startSample = Math.floor(timeSec * vSr);
    const endSample = Math.min(vocalCh.length, Math.floor((timeSec + 1 / envRate) * vSr));
    let sumSq = 0;
    let count = 0;
    for (let i = startSample; i < endSample; i += 4) {
      const s = vocalCh[i] || 0;
      sumSq += s * s;
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    env[frame] = Math.min(1, rms * 4.2);
  }

  return {
    wavBlob,
    wavUrl,
    durationSec: renderedBuffer.duration,
    amplitudeEnvelope: env,
  };
}
