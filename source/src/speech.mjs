export function createReadAloud({onChange, onEnd}) {
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  const available = Boolean(synth && Utterance);
  let state = available ? 'idle' : 'unavailable';
  let current = null;

  function setState(value) {
    if (state === value) return;
    state = value;
    onChange();
  }

  function cancel() {
    if (!current) return;
    current = null;
    synth.cancel();
    if (synth.paused) synth.resume();
  }

  function play(text) {
    if (!available || !text) return;
    cancel();
    const utterance = new Utterance(text);
    utterance.rate = 0.5;
    const english = synth.getVoices().filter(voice => voice.localService && /^en\b/i.test(voice.lang));
    const voice = english.find(voice => voice.default) ?? english[0];
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? 'en';
    current = utterance;
    utterance.onend = () => {
      if (current !== utterance) return;
      current = null;
      if (state === 'playing' && !onEnd()) setState('finished');
    };
    utterance.onerror = () => {
      if (current !== utterance) return;
      current = null;
      setState('error');
    };
    setState('playing');
    try {
      synth.speak(utterance);
    } catch {
      current = null;
      setState('error');
    }
  }

  return {
    get state() { return state; },
    available,
    toggle(text) {
      if (state === 'playing') {
        synth.pause();
        setState('paused');
      } else if (state === 'paused' && current) {
        synth.resume();
        setState('playing');
      } else {
        play(text);
      }
    },
    seek(text) {
      if (state === 'playing') {
        play(text);
      } else {
        cancel();
        if (available && state !== 'paused') setState('idle');
      }
    },
    stop() {
      cancel();
      if (available) setState('idle');
    },
  };
}
