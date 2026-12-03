const FOCUS_KINDS = new Set(['suffix', 'schwa', 'stress', 'contrast']);

export function escapeLearningHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function isFinalSchwaUnit(unit) {
  return Number(unit?.number) === 8 || unit?.id === 'unit-08';
}

export function validFocusRanges(text, ranges) {
  if (typeof text !== 'string' || !Array.isArray(ranges)) return false;
  if (!ranges.every(range => range && Number.isInteger(range.start) && Number.isInteger(range.end)
    && range.start >= 0 && range.end > range.start && range.end <= text.length && FOCUS_KINDS.has(range.kind))) return false;
  const ordered = [...ranges].sort((left, right) => left.start - right.start);
  return ordered.every((range, index) => !index || range.start >= ordered[index - 1].end);
}

function focusRanges(text, ranges) {
  if (!validFocusRanges(text, ranges)) return escapeLearningHTML(text);
  let cursor = 0;
  let output = '';
  for (const range of [...ranges].sort((left, right) => left.start - right.start)) {
    output += escapeLearningHTML(text.slice(cursor, range.start));
    output += `<mark class="learning-focus learning-focus--${range.kind}">${escapeLearningHTML(text.slice(range.start, range.end))}</mark>`;
    cursor = range.end;
  }
  return output + escapeLearningHTML(text.slice(cursor));
}

/**
 * Escape text, then mark exact learning segments without accepting raw HTML.
 * Segments use the shape {text, kind}; unsupported kinds are ignored.
 */
export function focusText(text, segments = []) {
  const source = String(text ?? '');
  const candidates = segments
    .filter(segment => FOCUS_KINDS.has(segment?.kind) && String(segment?.text ?? ''))
    .map(segment => ({text: String(segment.text), kind: segment.kind}))
    .sort((left, right) => right.text.length - left.text.length);

  let cursor = 0;
  let output = '';
  while (cursor < source.length) {
    const match = candidates.find(candidate => source.startsWith(candidate.text, cursor));
    if (!match) {
      output += escapeLearningHTML(source[cursor]);
      cursor += 1;
      continue;
    }
    output += `<mark class="learning-focus learning-focus--${match.kind}">${escapeLearningHTML(match.text)}</mark>`;
    cursor += match.text.length;
  }
  return output;
}

export function learningWord(word, unit) {
  const spelling = String(word?.word ?? '');
  if (word?.learningFocus?.spelling !== undefined) return focusRanges(spelling, word.learningFocus.spelling);
  const ending = String(word?.ending ?? '').toLowerCase();
  if (!isFinalSchwaUnit(unit) || !['al', 'el', 'il', 'le'].includes(ending) || !spelling.toLowerCase().endsWith(ending)) {
    return escapeLearningHTML(spelling);
  }
  const start = spelling.length - ending.length;
  return `${escapeLearningHTML(spelling.slice(0, start))}<mark class="learning-focus learning-focus--suffix" data-ending="${ending}">${escapeLearningHTML(spelling.slice(start))}</mark>`;
}

export function learningIpa(word, unit) {
  const ipa = String(word?.ipa ?? '');
  if (word?.learningFocus?.ipa !== undefined) return focusRanges(ipa, word.learningFocus.ipa);
  if (!isFinalSchwaUnit(unit)) return escapeLearningHTML(ipa);

  const segments = [
    {text: 'ˈ', kind: 'stress'},
    {text: 'ˌ', kind: 'stress'},
    {text: 'əl', kind: 'schwa'},
  ];
  if (word?.id === 'angel') segments.push({text: 'eɪ', kind: 'contrast'}, {text: 'dʒ', kind: 'contrast'});
  if (word?.id === 'angle') segments.push({text: 'æ', kind: 'contrast'}, {text: 'ŋɡ', kind: 'contrast'});
  return focusText(ipa, segments);
}

export function learningStress(word, unit) {
  const stress = String(word?.stress ?? '');
  if (word?.learningFocus?.stress !== undefined) return focusRanges(stress, word.learningFocus.stress);
  if (!isFinalSchwaUnit(unit)) return escapeLearningHTML(stress);
  const stressedSyllable = stress.match(/[A-Z]+/)?.[0];
  return stressedSyllable
    ? focusText(stress, [{text: stressedSyllable, kind: 'stress'}])
    : escapeLearningHTML(stress);
}
