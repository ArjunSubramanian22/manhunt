let context: AudioContext | null = null

function tone(frequency: number, duration: number, gainValue: number) {
  const audio = context ?? new AudioContext()
  context = audio
  const oscillator = audio.createOscillator()
  const gain = audio.createGain()
  oscillator.frequency.value = frequency
  oscillator.type = 'sine'
  gain.gain.value = gainValue
  oscillator.connect(gain)
  gain.connect(audio.destination)
  oscillator.start()
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + duration)
  oscillator.stop(audio.currentTime + duration)
}

export async function playAlert(kind: 'warning' | 'danger' | 'success') {
  try {
    if (kind === 'danger') {
      tone(740, 0.18, 0.08)
      setTimeout(() => tone(520, 0.22, 0.08), 180)
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([80, 40, 80])
    } else if (kind === 'warning') {
      tone(520, 0.16, 0.06)
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(40)
    } else {
      tone(880, 0.12, 0.05)
    }
  } catch {
    // Autoplay policies can block sound until the player taps the page.
  }
}

export async function tapFeedback() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(12)
}
