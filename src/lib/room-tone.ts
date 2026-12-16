// Very quiet filtered noise, so the call feels like a phone in an office or a car.
export function startRoomTone(): () => void {
  const context = new AudioContext();
  const length = Math.floor(context.sampleRate * 2);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let carry = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    carry = carry * 0.98 + white * 0.02;
    data[i] = carry;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 380;
  const gain = context.createGain();
  gain.gain.value = 0.025;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(context.destination);
  source.start();
  return () => {
    source.stop();
    void context.close();
  };
}
