const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];

const TENS = [
  '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
];

function integerToWords(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (n < 0) return `minus ${integerToWords(Math.abs(n))}`;
  if (n === 0) return 'zero';
  if (n < 20) return ONES[n];
  if (n < 100) {
    const rem = n % 10;
    return rem === 0 ? TENS[Math.floor(n / 10)] : `${TENS[Math.floor(n / 10)]}-${ONES[rem]}`;
  }
  if (n < 1000) {
    const rem = n % 100;
    const head = `${ONES[Math.floor(n / 100)]} hundred`;
    return rem === 0 ? head : `${head} ${integerToWords(rem)}`;
  }
  if (n < 1_000_000) {
    const rem = n % 1000;
    const head = `${integerToWords(Math.floor(n / 1000))} thousand`;
    return rem === 0 ? head : `${head} ${integerToWords(rem)}`;
  }
  return String(n);
}

function digitsToWords(digits: string): string {
  return digits
    .split('')
    .map((ch) => (ch >= '0' && ch <= '9' ? ONES[Number(ch)] : ch))
    .join(' ');
}

function numberTokenToWords(raw: string): string {
  const cleaned = raw.replace(/,/g, '');
  const isNegative = cleaned.startsWith('-');
  const unsigned = isNegative ? cleaned.slice(1) : cleaned;
  const signPrefix = isNegative ? 'minus ' : '';

  if (unsigned.includes('.')) {
    const [wholePart, fracPart] = unsigned.split('.');
    const wholeWords = wholePart === '' ? 'zero' : integerToWords(Number(wholePart));
    const fracWords = digitsToWords(fracPart);
    return `${signPrefix}${wholeWords} point ${fracWords}`;
  }

  return `${signPrefix}${integerToWords(Number(unsigned))}`;
}

function spellLetters(letters: string): string {
  return letters.split('').join(' ');
}

/**
 * Dynamically normalizes written technical/solar English into unambiguous spoken text
 * while preserving signs, decimals, leading zeros, negations, and meaning.
 */
export function normalizeTextForSpeech(input: string): string {
  let text = input.trim();
  if (!text) return '';

  // 1. Strip Markdown formatting markers without altering words or negations ("**Do not restart**")
  text = text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/^#+\s*/gm, '');

  // 2. Hyphenated equipment identifiers (e.g., "PV-1024" -> "P V one zero two four", "BESS-07" -> "B E S S zero seven")
  text = text.replace(/\b([A-Z]{2,6})-(\d+)\b/g, (_, prefix: string, digits: string) => {
    return `${spellLetters(prefix)} ${digitsToWords(digits)}`;
  });

  // 3. Leading-zero codes / identifiers (e.g., "alarm 039" -> "alarm zero three nine")
  text = text.replace(
    /\b(alarm|code|error|fault|id|ticket|unit)\s+(0\d+)\b/gi,
    (_, label: string, digits: string) => `${label} ${digitsToWords(digits)}`
  );

  // 4. Currency tokens (e.g., "INR 12,500" -> "twelve thousand five hundred rupees")
  text = text.replace(/\bINR\s+(-?\d[\d,]*(?:\.\d+)?)\b/g, (_, amount: string) => {
    const numeric = Math.abs(Number(amount.replace(/,/g, '')));
    const unit = numeric === 1 ? 'rupee' : 'rupees';
    return `${numberTokenToWords(amount)} ${unit}`;
  });

  // 5. Complete unit tokens ordered longest-first (kWh before kW, MWp before MW, V DC before V)

  const unitRules: Array<[RegExp, string, string]> = [
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*kWh\b/g, 'kilowatt-hour', 'kilowatt-hours'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*MWh\b/g, 'megawatt-hour', 'megawatt-hours'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*MWp\b/g, 'megawatt peak', 'megawatts peak'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*kWp\b/g, 'kilowatt peak', 'kilowatts peak'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*kW\b/g, 'kilowatt', 'kilowatts'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*MW\b/g, 'megawatt', 'megawatts'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*V\s*DC\b/g, 'volt D C', 'volts D C'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*V\s*AC\b/g, 'volt A C', 'volts A C'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*Hz\b/g, 'hertz', 'hertz'],
    [/(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)\s*%/g, 'percent', 'percent'],
  ];


  for (const [pattern, singular, plural] of unitRules) {
    text = text.replace(pattern, (_, numStr: string) => {
      const numeric = Math.abs(Number(numStr.replace(/,/g, '')));
      const unitWord = numeric === 1 ? singular : plural;
      return `${numberTokenToWords(numStr)} ${unitWord}`;
    });
  }

  // 6. Domain acronyms as standalone tokens
  text = text
    .replace(/\bSOC\b/g, 'state of charge')
    .replace(/\bMPPT\b/g, 'M P P T')
    .replace(/\bBESS\b/g, 'B E S S')
    .replace(/\bPV\b/g, 'P V')
    .replace(/\bDC\b/g, 'D C')
    .replace(/\bAC\b/g, 'A C');

  // 7. Remaining standalone numbers (excluding clock times like 09:15)
  text = text.replace(/(?<![:\d-])(-?\d[\d,]*(?:\.\d+)?)(?![:\d])/g, (_, numStr: string) => {
    return numberTokenToWords(numStr);
  });

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Splits normalized text into sentence chunks so TTS can synthesize and begin
 * playing the first sentence immediately while generating subsequent sentences.
 */
export function splitIntoSpeechChunks(normalizedText: string): string[] {
  if (!normalizedText.trim()) return [];
  const rawChunks = normalizedText
    .split(/(?<=[.!?;])\s+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  return rawChunks.length > 0 ? rawChunks : [normalizedText.trim()];
}
