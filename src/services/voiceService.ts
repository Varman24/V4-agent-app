export const V4_GREETING = 'Helloo dude here is your agent V4';

let currentAudio: HTMLAudioElement | null = null;
let customAudioUrl: string | null = null;
let customAudioName: string | null = null;

export function setCustomWakeAudio(file: File | null): { url: string | null; name: string | null } {
  if (customAudioUrl) {
    URL.revokeObjectURL(customAudioUrl);
    customAudioUrl = null;
    customAudioName = null;
  }
  if (file) {
    customAudioUrl = URL.createObjectURL(file);
    customAudioName = file.name;
  }
  return { url: customAudioUrl, name: customAudioName };
}

export function getCustomWakeAudioName(): string | null {
  return customAudioName;
}

export function stopWakeAudio(): void {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function pickDeepCalmMaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  // Prefer natural deep English male assistant voices without imitating any real actor
  const preferredTokens = [
    'daniel',
    'google uk english male',
    'microsoft mark',
    'microsoft george',
    'microsoft david',
    'oliver',
    'arthur',
    'ryan',
    'alex',
    'fred',
    'male',
  ];

  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = englishVoices.length > 0 ? englishVoices : voices;

  for (const token of preferredTokens) {
    const found = pool.find((v) => v.name.toLowerCase().includes(token));
    if (found) return found;
  }
  return pool[0] ?? null;
}

export function speakV4Greeting(muted: boolean, onEnd?: () => void): void {
  stopWakeAudio();
  if (muted) {
    onEnd?.();
    return;
  }

  if (customAudioUrl) {
    const audio = new Audio(customAudioUrl);
    currentAudio = audio;
    audio.onended = () => {
      currentAudio = null;
      onEnd?.();
    };
    audio.onerror = () => {
      currentAudio = null;
      fallbackSpeech(onEnd);
    };
    audio.play().catch(() => fallbackSpeech(onEnd));
    return;
  }

  fallbackSpeech(onEnd);
}

function fallbackSpeech(onEnd?: () => void): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return;
  }

  const run = () => {
    const utter = new SpeechSynthesisUtterance(V4_GREETING);
    const voice = pickDeepCalmMaleVoice();
    if (voice) utter.voice = voice;
    utter.lang = voice?.lang || 'en-IN';
    utter.pitch = 0.84;
    utter.rate = 0.94;
    utter.volume = 1;
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utter);
  };

  if (window.speechSynthesis.getVoices().length === 0) {
    const timer = window.setTimeout(run, 250);
    window.speechSynthesis.onvoiceschanged = () => {
      window.clearTimeout(timer);
      window.speechSynthesis.onvoiceschanged = null;
      run();
    };
  } else {
    run();
  }
}

export interface SpeechRecognitionHandle {
  stop: () => void;
}

type BrowserSpeechRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function isVoiceRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export async function startLeaveVoiceCapture(callbacks: {
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): Promise<SpeechRecognitionHandle | null> {
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    callbacks.onError('Voice input is not supported in this browser. Type your leave request below.');
    callbacks.onEnd();
    return null;
  }

  // Explicitly request microphone permission first so users get a clear prompt and message
  if (navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      callbacks.onError('Microphone access was blocked. Allow microphone permission or type your leave request.');
      callbacks.onEnd();
      return null;
    }
  }

  try {
    const recognition = new Ctor();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        callbacks.onTranscript(transcript.trim());
      }
    };
    recognition.onerror = (event) => {
      const msg =
        event.error === 'not-allowed'
          ? 'Microphone permission denied. Type your leave request instead.'
          : event.error === 'no-speech'
            ? 'No speech detected. Try again or type your request.'
            : 'Voice capture stopped. You can type your leave request below.';
      callbacks.onError(msg);
    };
    recognition.onend = () => callbacks.onEnd();
    recognition.start();

    return {
      stop: () => {
        try {
          recognition.stop();
        } catch {
          // ignore already stopped
        }
      },
    };
  } catch {
    callbacks.onError('Could not start voice capture. Type your leave request instead.');
    callbacks.onEnd();
    return null;
  }
}
