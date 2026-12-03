const TARGET_RATE = 16000;
const MAX_SECONDS = 30;

function tokenize(text) {
  const normalizedApostrophes = String(text ?? '').replace(/[\u2018\u2019]/g, "'");
  const words = normalizedApostrophes.match(/[A-Za-z]+(?:'[A-Za-z]+)*/g) || [];
  return words.map(word => ({raw: word, normalized: word.toLowerCase()}));
}

/**
 * Compare the transcript with the expected sentence without changing either text.
 * The result describes word recognition only. It is not a pronunciation score.
 */
export function compareHeardWords(expected, heard) {
  const expectedText = String(expected ?? '');
  const heardText = String(heard ?? '');
  const expectedTokens = tokenize(expectedText);
  const heardTokens = tokenize(heardText);
  const rows = expectedTokens.length + 1;
  const columns = heardTokens.length + 1;
  const lcs = Array.from({length: rows}, () => new Uint16Array(columns));

  for (let expectedIndex = expectedTokens.length - 1; expectedIndex >= 0; expectedIndex -= 1) {
    for (let heardIndex = heardTokens.length - 1; heardIndex >= 0; heardIndex -= 1) {
      lcs[expectedIndex][heardIndex] = expectedTokens[expectedIndex].normalized === heardTokens[heardIndex].normalized
        ? lcs[expectedIndex + 1][heardIndex + 1] + 1
        : Math.max(lcs[expectedIndex + 1][heardIndex], lcs[expectedIndex][heardIndex + 1]);
    }
  }

  const alignment = [];
  let expectedIndex = 0;
  let heardIndex = 0;
  while (expectedIndex < expectedTokens.length || heardIndex < heardTokens.length) {
    const expectedWord = expectedTokens[expectedIndex];
    const heardWord = heardTokens[heardIndex];
    if (expectedWord && heardWord && expectedWord.normalized === heardWord.normalized) {
      alignment.push({type: 'match', expected: expectedWord.raw, heard: heardWord.raw});
      expectedIndex += 1;
      heardIndex += 1;
    } else if (heardWord && (!expectedWord || lcs[expectedIndex][heardIndex + 1] > lcs[expectedIndex + 1][heardIndex])) {
      alignment.push({type: 'extra', expected: null, heard: heardWord.raw});
      heardIndex += 1;
    } else if (expectedWord) {
      alignment.push({type: 'missing', expected: expectedWord.raw, heard: null});
      expectedIndex += 1;
    }
  }

  const matches = alignment.filter(item => item.type === 'match').length;
  const missing = alignment.filter(item => item.type === 'missing').length;
  const extra = alignment.filter(item => item.type === 'extra').length;
  return {
    expected: expectedText,
    heard: heardText,
    expectedWords: expectedTokens.map(token => token.raw),
    heardWords: heardTokens.map(token => token.raw),
    alignment,
    counts: {
      expected: expectedTokens.length,
      heard: heardTokens.length,
      matches,
      missing,
      extra,
    },
    complete: missing === 0 && extra === 0,
  };
}

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
}

/** Encode finite mono samples as a 16 kHz PCM16 RIFF/WAV byte array. */
export function encodeMonoWav(samples, sourceRate) {
  if (!(samples instanceof Float32Array)) throw new TypeError('Samples must be a Float32Array.');
  if (!samples.length) throw new RangeError('Recording is empty.');
  if (!Number.isFinite(sourceRate) || sourceRate <= 0) throw new RangeError('Sample rate must be positive and finite.');
  if (samples.length / sourceRate > MAX_SECONDS) throw new RangeError('Recording must be 30 seconds or shorter.');
  for (const sample of samples) {
    if (!Number.isFinite(sample)) throw new RangeError('Recording contains a non-finite sample.');
  }

  const outputLength = Math.max(1, Math.round(samples.length * TARGET_RATE / sourceRate));
  const dataBytes = outputLength * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let index = 0; index < outputLength; index += 1) {
    const sourcePosition = index * sourceRate / TARGET_RATE;
    const leftIndex = Math.min(Math.floor(sourcePosition), samples.length - 1);
    const rightIndex = Math.min(leftIndex + 1, samples.length - 1);
    const fraction = sourcePosition - leftIndex;
    const interpolated = samples[leftIndex] + (samples[rightIndex] - samples[leftIndex]) * fraction;
    const clamped = Math.max(-1, Math.min(1, interpolated));
    const pcm = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(44 + index * 2, pcm, true);
  }
  return bytes;
}

function decodeRecording(context, buffer) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const accept = value => { if (!settled) { settled = true; resolve(value); } };
    const decline = error => { if (!settled) { settled = true; reject(error); } };
    try {
      const result = context.decodeAudioData(buffer, accept, decline);
      if (result?.then) result.then(accept, decline);
    } catch (error) {
      decline(error);
    }
  });
}

/** Decode a browser recording, downmix its channels, and return a WAV Blob. */
export async function recordingToWav(blob) {
  if (!blob || typeof blob.arrayBuffer !== 'function') throw new TypeError('Recording must provide arrayBuffer().');
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Context) throw new Error('Audio decoding is unavailable in this browser.');
  const context = new Context();
  try {
    const decoded = await decodeRecording(context, await blob.arrayBuffer());
    if (!decoded || !Number.isInteger(decoded.numberOfChannels) || decoded.numberOfChannels < 1 || !Number.isInteger(decoded.length) || decoded.length < 1) {
      throw new RangeError('Decoded recording is empty.');
    }
    const mono = new Float32Array(decoded.length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const channelData = decoded.getChannelData(channel);
      if (!(channelData instanceof Float32Array) || channelData.length !== decoded.length) throw new RangeError('Decoded channel data is invalid.');
      for (let index = 0; index < decoded.length; index += 1) mono[index] += channelData[index] / decoded.numberOfChannels;
    }
    return new Blob([encodeMonoWav(mono, decoded.sampleRate)], {type: 'audio/wav'});
  } finally {
    try { await context.close(); } catch {}
  }
}
