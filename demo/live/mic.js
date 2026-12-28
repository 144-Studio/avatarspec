// The visitor's microphone. It is asked for on a press, switched off except while the button is held, and let go at the end.

// An iPhone may close a microphone when the page says that it only plays sound. So it is told first, and voice/sound.js then
// leaves the setting alone, whatever else on the page starts to play.
const both = (yes) => { const s = navigator.audioSession; if (s) { if (yes) s.type = 'play-and-record'; else if (s.type === 'play-and-record') s.type = 'auto'; } };

export async function openMic(onSound) {
  both(true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { both(false); throw e; }
  const context = new AudioContext(), [track] = stream.getAudioTracks();
  const stop = () => { track.stop(); context.close().catch(() => {}); both(false); };
  try {
    track.enabled = false;
    await context.audioWorklet.addModule(new URL('mic-worklet.js', import.meta.url));
    const node = new AudioWorkletNode(context, 'mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = ({ data }) => { if (track.enabled) onSound(data); };
    context.createMediaStreamSource(stream).connect(node);
    await context.resume();
  } catch (e) { stop(); throw e; }
  return { get on() { return track.enabled; }, set on(yes) { track.enabled = yes; }, stop };
}
