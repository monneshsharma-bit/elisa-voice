import { WorkspaceLanguage } from '../types/chat';
import { setElisaVocalAmplitude } from './elisaSinging';
import { apiUrl } from './nameExtractor';
import { getCurrentFirebaseIdToken } from './firebase';

export interface GeminiLiveCallbacks {
  onReady?: (model?: string) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onSpeakingChange?: (speaking: boolean) => void;
  onInterrupted?: () => void;
  onTurnComplete?: () => void;
  onError?: (message: string, code?: string) => void;
  onClose?: () => void;
}

export interface GeminiLiveController {
  disconnect: () => void;
  interrupt: () => void;
  setMuted: (muted: boolean) => void;
  setLanguage: (language: WorkspaceLanguage) => void;
  sendText: (text: string) => void;
}

async function buildLiveWsUrl(language: WorkspaceLanguage, userName?: string): Promise<string> {
  const httpPath = apiUrl('/api/live-voice');
  let baseHttpUrl: URL;
  if (httpPath.startsWith('http://') || httpPath.startsWith('https://')) {
    baseHttpUrl = new URL(httpPath);
  } else {
    baseHttpUrl = new URL(httpPath, window.location.origin);
  }
  baseHttpUrl.protocol = baseHttpUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  baseHttpUrl.searchParams.set('lang', language);
  if (userName && userName.trim()) {
    baseHttpUrl.searchParams.set('userName', userName.trim().slice(0, 48));
  }
  const idToken = await getCurrentFirebaseIdToken(false);
  if (idToken) {
    baseHttpUrl.searchParams.set('token', idToken);
  }
  return baseHttpUrl.toString();
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Int16Array {
  const targetRate = 16000;
  if (!Number.isFinite(sourceRate) || sourceRate <= targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += input[i];
      count += 1;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function parseSampleRateFromMime(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d{4,6})/i);
  if (match?.[1]) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 48000) {
      return parsed;
    }
  }
  return 24000;
}

export async function connectGeminiLiveVoice(params: {
  language: WorkspaceLanguage;
  userName?: string;
  callbacks: GeminiLiveCallbacks;
}): Promise<GeminiLiveController> {
  const { language, userName, callbacks } = params;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is unavailable in this environment.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  let closed = false;
  let muted = false;
  let inputCtx: AudioContext | null = null;
  let outputCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let silentGain: GainNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let ampTimer: number | null = null;
  let nextPlayTime = 0;
  const activeSources = new Set<AudioBufferSourceNode>();
  let speaking = false;

  const setSpeaking = (next: boolean) => {
    if (speaking !== next) {
      speaking = next;
      callbacks.onSpeakingChange?.(next);
    }
  };

  const stopAllPlayback = () => {
    for (const src of Array.from(activeSources)) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped buffer source
      }
    }
    activeSources.clear();
    if (outputCtx) {
      nextPlayTime = outputCtx.currentTime;
    } else {
      nextPlayTime = 0;
    }
    setElisaVocalAmplitude(0);
    setSpeaking(false);
  };

  const wsUrl = await buildLiveWsUrl(language, userName);
  const ws = new WebSocket(wsUrl);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    stopAllPlayback();

    if (ampTimer !== null) {
      window.clearInterval(ampTimer);
      ampTimer = null;
    }

    try {
      processorNode?.disconnect();
      sourceNode?.disconnect();
      silentGain?.disconnect();
      analyserNode?.disconnect();
    } catch {
      // Ignore disconnect races
    }
    processorNode = null;
    sourceNode = null;
    silentGain = null;
    analyserNode = null;

    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore track stop failure
      }
    });

    if (inputCtx && inputCtx.state !== 'closed') {
      void inputCtx.close().catch(() => {});
    }
    if (outputCtx && outputCtx.state !== 'closed') {
      void outputCtx.close().catch(() => {});
    }
    inputCtx = null;
    outputCtx = null;

    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
    }
    setElisaVocalAmplitude(0);
    callbacks.onClose?.();
  };

  try {
    outputCtx = new AudioCtx({ sampleRate: 24000 });
    if (outputCtx.state === 'suspended') {
      await outputCtx.resume();
    }
    analyserNode = outputCtx.createAnalyser();
    analyserNode.fftSize = 256;
    analyserNode.connect(outputCtx.destination);

    const analyserBuf = new Uint8Array(analyserNode.frequencyBinCount);
    ampTimer = window.setInterval(() => {
      if (closed || !analyserNode || activeSources.size === 0) {
        if (activeSources.size === 0) {
          setElisaVocalAmplitude(0);
        }
        return;
      }
      analyserNode.getByteTimeDomainData(analyserBuf);
      let sumSq = 0;
      for (let i = 0; i < analyserBuf.length; i += 1) {
        const norm = (analyserBuf[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / analyserBuf.length);
      setElisaVocalAmplitude(Math.min(1, rms * 4.2));
    }, 45);

    inputCtx = new AudioCtx({ sampleRate: 16000 });
    if (inputCtx.state === 'suspended') {
      await inputCtx.resume();
    }
    sourceNode = inputCtx.createMediaStreamSource(stream);
    processorNode = inputCtx.createScriptProcessor(2048, 1, 1);
    silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    processorNode.onaudioprocess = (event) => {
      if (closed || muted || ws.readyState !== WebSocket.OPEN) return;
      const channelData = event.inputBuffer.getChannelData(0);
      const pcm16 = downsampleTo16k(channelData, inputCtx?.sampleRate ?? 16000);
      const b64 = int16ToBase64(pcm16);
      ws.send(JSON.stringify({ type: 'audio', data: b64 }));
    };

    sourceNode.connect(processorNode);
    processorNode.connect(silentGain);
    silentGain.connect(inputCtx.destination);
  } catch (err) {
    cleanup();
    throw err;
  }

  ws.onmessage = (event) => {
    if (closed) return;
    try {
      const payload = JSON.parse(String(event.data)) as {
        type?: string;
        model?: string;
        data?: string;
        mimeType?: string;
        text?: string;
        message?: string;
        code?: string;
      };

      if (payload.type === 'ready') {
        callbacks.onReady?.(payload.model);
        return;
      }

      if (payload.type === 'interrupted') {
        stopAllPlayback();
        callbacks.onInterrupted?.();
        return;
      }

      if (payload.type === 'input_transcript' && payload.text) {
        callbacks.onInputTranscript?.(payload.text);
        return;
      }

      if (payload.type === 'output_transcript' && payload.text) {
        callbacks.onOutputTranscript?.(payload.text);
        return;
      }

      if (payload.type === 'turn_complete') {
        if (activeSources.size === 0) {
          setSpeaking(false);
        }
        callbacks.onTurnComplete?.();
        return;
      }

      if (payload.type === 'audio' && payload.data && outputCtx && analyserNode) {
        if (outputCtx.state === 'suspended') {
          void outputCtx.resume();
        }
        const int16 = base64ToInt16(payload.data);
        if (int16.length === 0) return;

        const rate = parseSampleRateFromMime(payload.mimeType);
        const audioBuffer = outputCtx.createBuffer(1, int16.length, rate);
        const floatChannel = audioBuffer.getChannelData(0);
        for (let i = 0; i < int16.length; i += 1) {
          floatChannel[i] = int16[i] / 0x8000;
        }

        const bufSrc = outputCtx.createBufferSource();
        bufSrc.buffer = audioBuffer;
        bufSrc.connect(analyserNode);

        const now = outputCtx.currentTime;
        const startAt = Math.max(now + 0.015, nextPlayTime);
        nextPlayTime = startAt + audioBuffer.duration;

        activeSources.add(bufSrc);
        setSpeaking(true);

        bufSrc.onended = () => {
          activeSources.delete(bufSrc);
          if (activeSources.size === 0) {
            setElisaVocalAmplitude(0);
            setSpeaking(false);
          }
        };

        bufSrc.start(startAt);
        return;
      }

      if (payload.type === 'error') {
        callbacks.onError?.(payload.message || 'Gemini Live session error.', payload.code);
      }
    } catch {
      // Ignore malformed frame
    }
  };

  ws.onerror = () => {
    if (!closed) {
      callbacks.onError?.('Live Voice WebSocket connection failed.', 'WS_ERROR');
    }
  };

  ws.onclose = () => {
    if (!closed) {
      cleanup();
    }
  };

  return {
    disconnect: cleanup,
    interrupt: () => {
      stopAllPlayback();
      callbacks.onInterrupted?.();
    },
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    setLanguage: (nextLang: WorkspaceLanguage) => {
      if (!closed && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'lang', language: nextLang }));
      }
    },
    sendText: (text: string) => {
      const clean = text.trim();
      if (!closed && clean && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'text', text: clean }));
      }
    },
  };
}
