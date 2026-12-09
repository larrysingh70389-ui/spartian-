import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync } from 'node:crypto';
import { isIP } from 'node:net';
import {
  AttachmentBuilder,
  EmbedBuilder,
  SlashCommandBuilder
} from 'discord.js';
import figlet from 'figlet';
import QRCode from 'qrcode';
import { enforceCommandCooldown } from './cooldowns.js';
import type { SpartianCommand } from './types.js';

const blue = 0x5865f2;
const textLimit = 1200;

const morseEncode: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.',
  H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.',
  O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-',
  V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....',
  6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--',
  '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...',
  ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-',
  '"': '.-..-.', '$': '...-..-', '@': '.--.-.'
};
const morseDecode = new Map(Object.entries(morseEncode).map(([character, code]) => [code, character]));

const cryptoNetworks = [
  { value: 'btc', name: 'Bitcoin', scheme: 'bitcoin' },
  { value: 'eth', name: 'Ethereum', scheme: 'ethereum' },
  { value: 'ltc', name: 'Litecoin', scheme: 'litecoin' },
  { value: 'sol', name: 'Solana', scheme: 'solana' },
  { value: 'doge', name: 'Dogecoin', scheme: 'dogecoin' },
  { value: 'bch', name: 'Bitcoin Cash', scheme: 'bitcoincash' },
  { value: 'xrp', name: 'XRP', scheme: 'ripple' },
  { value: 'ada', name: 'Cardano', scheme: 'cardano' },
  { value: 'dot', name: 'Polkadot', scheme: 'polkadot' },
  { value: 'trx', name: 'TRON', scheme: 'tron' },
  { value: 'bnb', name: 'BNB Smart Chain', scheme: 'bnb' },
  { value: 'matic', name: 'Polygon', scheme: 'polygon' },
  { value: 'avax', name: 'Avalanche', scheme: 'avalanche' },
  { value: 'atom', name: 'Cosmos', scheme: 'cosmos' },
  { value: 'xmr', name: 'Monero', scheme: 'monero' },
  { value: 'zec', name: 'Zcash', scheme: 'zcash' },
  { value: 'dash', name: 'Dash', scheme: 'dash' },
  { value: 'usdt-erc20', name: 'USDT (ERC-20)', scheme: 'ethereum' },
  { value: 'usdt-trc20', name: 'USDT (TRC-20)', scheme: 'tron' },
  { value: 'usdc-erc20', name: 'USDC (ERC-20)', scheme: 'ethereum' }
] as const;

export type QrRequest =
  | { type: 'crypto'; network: string; address: string }
  | { type: 'esewa'; number: string; fullname: string }
  | { type: 'paypal'; ppid: string }
  | { type: 'text'; text: string }
  | { type: 'upi'; upiId: string; amount?: number; note?: string }
  | { type: 'url'; url: string };

function decodeUtf8(value: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(value);
  } catch {
    throw new Error('The decoded bytes are not valid UTF-8 text.');
  }
}

function decodeBase64(value: string): Buffer {
  if (!value || value.length > 6_000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('The supplied value is not valid base64.');
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.toString('base64') !== value) throw new Error('The supplied value is not valid base64.');
  return decoded;
}

function base32Decode(secret: string): Buffer {
  const normalized = secret.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z2-7]{16,128}={0,6}$/.test(normalized)) {
    throw new Error('Enter a valid Base32 authenticator secret.');
  }
  const unpadded = normalized.replace(/=+$/, '');
  if (unpadded.length % 8 === 1) throw new Error('Enter a valid Base32 authenticator secret.');

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let accumulator = 0;
  let bitCount = 0;
  const bytes: number[] = [];
  for (const character of unpadded) {
    const value = alphabet.indexOf(character);
    if (value < 0) throw new Error('Enter a valid Base32 authenticator secret.');
    accumulator = (accumulator << 5) | value;
    bitCount += 5;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((accumulator >>> bitCount) & 0xff);
      accumulator &= (1 << bitCount) - 1;
    }
  }
  if (bytes.length < 10) throw new Error('The authenticator secret is too short.');
  return Buffer.from(bytes);
}

export function generateTotp(secret: string, epochMs = Date.now()): { code: string; secondsRemaining: number } {
  if (!Number.isFinite(epochMs) || epochMs < 0) throw new Error('A valid time is required to generate a code.');
  const key = base32Decode(secret);
  const counter = Math.floor(epochMs / 30_000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(message).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = ((digest[offset]! & 0x7f) << 24)
    | ((digest[offset + 1]! & 0xff) << 16)
    | ((digest[offset + 2]! & 0xff) << 8)
    | (digest[offset + 3]! & 0xff);
  const code = String(binary % 1_000_000).padStart(6, '0');
  key.fill(0);
  message.fill(0);
  digest.fill(0);
  return { code, secondsRemaining: 30 - Math.floor((epochMs % 30_000) / 1000) };
}

export function encryptText(method: string, text: string, key?: string): string {
  const normalizedMethod = method.toLowerCase();
  if (!text || text.length > textLimit) throw new Error(`Text must contain between 1 and ${textLimit} characters.`);
  if (normalizedMethod === 'base64') return Buffer.from(text, 'utf8').toString('base64');
  if (normalizedMethod === 'morse') {
    const encoded = [...text.toUpperCase()].map(character => {
      if (character === ' ') return '/';
      const code = morseEncode[character];
      if (!code) throw new Error(`Morse encoding does not support “${character}”.`);
      return code;
    });
    const result = encoded.join(' ');
    if (result.length > 6_000) throw new Error('Morse output exceeds Discord’s 6000-character input limit. Use shorter text.');
    return result;
  }
  if (normalizedMethod !== 'secret-key') throw new Error('Choose base64, morse, or secret-key.');
  if (!key || key.length < 8 || key.length > 256) {
    throw new Error('Secret-key encryption requires a key between 8 and 256 characters.');
  }

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const derivedKey = scryptSync(key, salt, 32);
  try {
    const cipher = createCipheriv('aes-256-gcm', derivedKey, iv);
    const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return ['v1', salt.toString('base64'), iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
  } finally {
    derivedKey.fill(0);
  }
}

export function decryptText(method: string, text: string, key?: string): string {
  const normalizedMethod = method.toLowerCase();
  if (!text || text.length > 6_000) throw new Error('Enter encoded text no longer than 6000 characters.');
  if (normalizedMethod === 'base64') return decodeUtf8(decodeBase64(text));
  if (normalizedMethod === 'morse') {
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Enter valid Morse code.');
    const words = trimmed.split(/\s*\/\s*/);
    if (words.some(word => !word.trim())) throw new Error('The supplied value contains an invalid Morse sequence.');
    return words.map(word => word.trim().split(/\s+/).filter(Boolean).map(code => {
      const character = morseDecode.get(code);
      if (!character) throw new Error('The supplied value contains an invalid Morse sequence.');
      return character;
    }).join('')).join(' ');
  }
  if (normalizedMethod !== 'secret-key') throw new Error('Choose base64, morse, or secret-key.');
  if (!key || key.length < 8 || key.length > 256) {
    throw new Error('Secret-key decryption requires the original key between 8 and 256 characters.');
  }

  const parts = text.split(':');
  if (parts.length !== 5 || parts[0] !== 'v1') {
    throw new Error('This is not a supported secret-key ciphertext.');
  }
  const salt = decodeBase64(parts[1]!);
  const iv = decodeBase64(parts[2]!);
  const tag = decodeBase64(parts[3]!);
  const ciphertext = decodeBase64(parts[4]!);
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) {
    throw new Error('This is not a valid secret-key ciphertext.');
  }
  const derivedKey = scryptSync(key, salt, 32);
  try {
    const decipher = createDecipheriv('aes-256-gcm', derivedKey, iv);
    decipher.setAuthTag(tag);
    return decodeUtf8(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  } catch {
    throw new Error('The key is wrong or the ciphertext has been altered.');
  } finally {
    derivedKey.fill(0);
    salt.fill(0);
    iv.fill(0);
    tag.fill(0);
    ciphertext.fill(0);
  }
}

export function convertBinary(value: string): { result: string; decoded: boolean } {
  const normalized = value.trim();
  if (!normalized || normalized.length > 1_800) throw new Error('Enter between 1 and 1800 characters.');
  const compact = normalized.replace(/\s+/g, '');
  if (/^[01]+$/.test(compact) && compact.length % 8 === 0) {
    const bytes = Buffer.from(compact.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2)));
    return { result: decodeUtf8(bytes), decoded: true };
  }
  if (Buffer.byteLength(normalized, 'utf8') > 200) {
    throw new Error('Text to encode must be no longer than 200 UTF-8 bytes.');
  }
  const result = [...Buffer.from(normalized, 'utf8')]
    .map(byte => byte.toString(2).padStart(8, '0'))
    .join(' ');
  return { result, decoded: false };
}

const mathFunctions: Record<string, (values: number[]) => number> = {
  abs: values => Math.abs(values[0]!),
  sqrt: values => Math.sqrt(values[0]!),
  sin: values => Math.sin(values[0]!),
  cos: values => Math.cos(values[0]!),
  tan: values => Math.tan(values[0]!),
  asin: values => Math.asin(values[0]!),
  acos: values => Math.acos(values[0]!),
  atan: values => Math.atan(values[0]!),
  log: values => Math.log(values[0]!),
  ln: values => Math.log(values[0]!),
  log10: values => Math.log10(values[0]!),
  floor: values => Math.floor(values[0]!),
  ceil: values => Math.ceil(values[0]!),
  round: values => Math.round(values[0]!),
  min: values => Math.min(...values),
  max: values => Math.max(...values),
  pow: values => Math.pow(values[0]!, values[1]!)
};

function checkedNumber(value: number): number {
  if (!Number.isFinite(value)) throw new Error('The expression result is not a finite number.');
  return value;
}

export function evaluateMathExpression(expression: string): number {
  if (!expression.trim() || expression.length > 256) {
    throw new Error('Enter a mathematical expression between 1 and 256 characters.');
  }

  const tokens: string[] = [];
  const tokenPattern = /\s*(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z]+|[()+\-*/%^,])/y;
  let offset = 0;
  while (offset < expression.length) {
    if (!expression.slice(offset).trim()) break;
    tokenPattern.lastIndex = offset;
    const match = tokenPattern.exec(expression);
    if (!match) throw new Error('Only numbers, parentheses, arithmetic operators, and named math functions are allowed.');
    tokens.push(match[0].trim());
    offset = tokenPattern.lastIndex;
    if (tokens.length > 128) throw new Error('The expression contains too many tokens.');
  }

  let position = 0;
  const peek = (): string | undefined => tokens[position];
  const consume = (): string => {
    const token = tokens[position];
    if (token === undefined) throw new Error('The expression ended unexpectedly.');
    position += 1;
    return token;
  };
  const parseExpression = (minimumPrecedence = 0, depth = 0): number => {
    if (depth > 64) throw new Error('The expression is nested too deeply.');
    let left: number;
    const token = consume();
    if (token === '+' || token === '-') {
      const value = parseExpression(3, depth + 1);
      left = token === '-' ? -value : value;
    } else if (token === '(') {
      left = parseExpression(0, depth + 1);
      if (consume() !== ')') throw new Error('The expression has unmatched parentheses.');
    } else if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
      left = Number(token);
    } else if (/^[A-Za-z]+$/.test(token)) {
      const name = token.toLowerCase();
      if (peek() === '(') {
        consume();
        const values: number[] = [];
        if (peek() !== ')') {
          values.push(parseExpression(0, depth + 1));
          while (peek() === ',') {
            consume();
            values.push(parseExpression(0, depth + 1));
          }
        }
        if (consume() !== ')') throw new Error('A math function call is missing a closing parenthesis.');
        const fn = mathFunctions[name];
        if (!fn) throw new Error(`The function “${name}” is not supported.`);
        if ((name === 'min' || name === 'max') ? values.length < 1 : values.length !== (name === 'pow' ? 2 : 1)) {
          throw new Error(`The function “${name}” received the wrong number of arguments.`);
        }
        left = checkedNumber(fn(values));
      } else if (name === 'pi') {
        left = Math.PI;
      } else if (name === 'e') {
        left = Math.E;
      } else {
        throw new Error(`Unknown value “${name}”.`);
      }
    } else {
      throw new Error(`Unexpected token “${token}”.`);
    }

    while (true) {
      const operator = peek();
      const precedence = operator === '+' || operator === '-' ? 1
        : operator === '*' || operator === '/' || operator === '%' ? 2
          : operator === '^' ? 3 : -1;
      if (precedence < minimumPrecedence) break;
      consume();
      const right = parseExpression(precedence + (operator === '^' ? 0 : 1), depth + 1);
      if ((operator === '/' || operator === '%') && right === 0) {
        throw new Error('Division by zero is not allowed.');
      }
      if (operator === '+') left += right;
      else if (operator === '-') left -= right;
      else if (operator === '*') left *= right;
      else if (operator === '/') left /= right;
      else if (operator === '%') left %= right;
      else if (operator === '^') left **= right;
      left = checkedNumber(left);
    }
    return checkedNumber(left);
  };

  const result = parseExpression();
  if (position !== tokens.length) throw new Error(`Unexpected token “${tokens[position]}”.`);
  return result;
}

function parseWebUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Enter a complete URL beginning with http:// or https://.');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:')
    || !url.hostname
    || url.username
    || url.password) {
    throw new Error('Only public HTTP or HTTPS URLs without embedded credentials are supported.');
  }
  return url;
}

const trackingParameter = /^(utm_.+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|igshid|mc_cid|mc_eid|_ga|_gl|vero_id|vero_conv|ref_src|ref_url)$/i;

export function sanitizeUrl(input: string): { url: string; removed: string[] } {
  const url = parseWebUrl(input.trim());
  const removed: string[] = [];
  for (const key of [...url.searchParams.keys()]) {
    if (trackingParameter.test(key)) {
      removed.push(key);
      url.searchParams.delete(key);
    }
  }
  return { url: url.toString(), removed };
}

const searchEngines: Record<string, (query: string) => string> = {
  google: query => `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  bing: query => `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
  duckduckgo: query => `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
  youtube: query => `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
  reddit: query => `https://www.reddit.com/search/?q=${encodeURIComponent(query)}`,
  github: query => `https://github.com/search?q=${encodeURIComponent(query)}`,
  wikipedia: query => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(query)}`
};

export function buildQueryUrl(engine: string, query: string): string {
  const normalized = engine.toLowerCase();
  const build = searchEngines[normalized];
  if (!build) throw new Error('Choose Google, Bing, DuckDuckGo, YouTube, Reddit, GitHub, or Wikipedia.');
  if (!query.trim() || query.length > 200) throw new Error('Search text must contain between 1 and 200 characters.');
  return build(query.trim());
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!normalized || normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized.endsWith('.local')
    || normalized.endsWith('.internal')
    || normalized.endsWith('.test')
    || normalized.endsWith('.invalid')
    || normalized.endsWith('.example')
    || !normalized.includes('.')
    || /^[0-9.]+$/.test(normalized)) return true;
  if (isIP(normalized) !== 4) return isIP(normalized) === 6;
  const parts = normalized.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [first, second] = parts as [number, number, number, number];
  return first === 0 || first === 10 || first === 127
    || (first === 169 && second === 254)
    || (first === 172 && second! >= 16 && second! <= 31)
    || (first === 192 && second === 168)
    || first >= 224;
}

export function buildTinyUrlRequest(input: string): string {
  const url = parseWebUrl(input.trim());
  if (isPrivateOrLocalHostname(url.hostname)) {
    throw new Error('Local, private-network, and IP-literal URLs cannot be shortened.');
  }
  const endpoint = new URL('https://tinyurl.com/api-create.php');
  endpoint.searchParams.set('url', url.toString());
  return endpoint.toString();
}

export function parseYouTubeVideoId(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Enter a valid YouTube video URL.');
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return id;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    const id = url.searchParams.get('v')
      ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})(?:\/|$)/)?.[1];
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return id;
  }
  throw new Error('Enter a valid YouTube video URL.');
}

export function enlargeEmojiUrl(input: string): string {
  const match = input.trim().match(/^<(a?):[A-Za-z0-9_]{2,32}:(\d{17,20})>$/)
    ?? input.trim().match(/^(\d{17,20})$/);
  if (!match) throw new Error('Enter a custom emoji mention or its 17–20 digit ID.');
  const animated = match.length === 3 && match[1] === 'a';
  const id = match.length === 3 ? match[2] : match[1];
  const url = new URL(`https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}`);
  url.searchParams.set('size', '1024');
  url.searchParams.set('quality', 'lossless');
  return url.toString();
}

function cleanQrText(value: string, limit: number, label: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > limit) throw new Error(`${label} must contain between 1 and ${limit} characters.`);
  return normalized;
}

export function buildQrPayload(request: QrRequest): string {
  let payload: string;
  if (request.type === 'crypto') {
    const network = cryptoNetworks.find(item => item.value === request.network);
    const address = cleanQrText(request.address, 128, 'Address');
    if (!network) throw new Error('Choose a supported cryptocurrency network.');
    if (!/^[A-Za-z0-9:._-]{12,128}$/.test(address)) throw new Error('Enter a valid cryptocurrency address.');
    payload = `${network.scheme}:${address}`;
  } else if (request.type === 'esewa') {
    const number = request.number.trim();
    const fullname = cleanQrText(request.fullname, 100, 'Full name');
    if (!/^\d{8,15}$/.test(number)) throw new Error('Enter a valid eSewa phone or account number (8–15 digits).');
    payload = JSON.stringify({ eSewa_id: number, name: fullname });
  } else if (request.type === 'paypal') {
    const ppid = cleanQrText(request.ppid, 50, 'PayPal ID');
    if (ppid.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ppid)) throw new Error('Enter a valid PayPal email address or PayPal.Me name.');
      const url = new URL('https://www.paypal.com/paypalme/send');
      url.searchParams.set('recipient', ppid);
      payload = url.toString();
    } else {
      if (!/^[A-Za-z0-9._-]{1,50}$/.test(ppid)) throw new Error('Enter a valid PayPal.Me name.');
      payload = `https://www.paypal.com/paypalme/${encodeURIComponent(ppid)}`;
    }
  } else if (request.type === 'text') {
    payload = cleanQrText(request.text, 2_000, 'QR text');
  } else if (request.type === 'upi') {
    const upiId = cleanQrText(request.upiId, 25, 'UPI ID');
    if (!/^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$/.test(upiId)) {
      throw new Error('Enter a valid UPI ID, such as name@bank.');
    }
    if (request.amount !== undefined && (!Number.isFinite(request.amount) || request.amount <= 0)) {
      throw new Error('The UPI amount must be greater than zero.');
    }
    const note = request.note ? cleanQrText(request.note, 100, 'UPI note') : undefined;
    const url = new URL('upi://pay');
    url.searchParams.set('pa', upiId);
    url.searchParams.set('pn', 'RecipientName');
    if (request.amount !== undefined) {
      url.searchParams.set('am', request.amount.toFixed(2).replace(/\.?0+$/, ''));
      url.searchParams.set('cu', 'INR');
    }
    if (note) url.searchParams.set('tn', note);
    payload = url.toString();
  } else {
    payload = parseWebUrl(request.url.trim()).toString();
  }
  if (Buffer.byteLength(payload, 'utf8') > 2_200) throw new Error('This QR payload is too large to encode.');
  return payload;
}

export async function createQrPng(payload: string): Promise<Buffer> {
  return QRCode.toBuffer(payload, {
    type: 'png',
    width: 512,
    margin: 4,
    errorCorrectionLevel: 'M'
  });
}

async function replyWithQr(interaction: Parameters<SpartianCommand['execute']>[0], payload: string): Promise<void> {
  const image = await createQrPng(payload);
  const attachment = new AttachmentBuilder(image, { name: 'spartan-qr.png' });
  const embed = new EmbedBuilder()
    .setColor(blue)
    .setTitle('QR code')
    .setDescription('Scan this code to open the encoded content.')
    .setImage('attachment://spartan-qr.png');
  await interaction.reply({ embeds: [embed], files: [attachment], ephemeral: true });
}

async function replyWithTextOutput(
  interaction: Parameters<SpartianCommand['execute']>[0],
  label: string,
  result: string
): Promise<void> {
  const hasControlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(result);
  if (result.length > 1_800 || hasControlCharacters) {
    const attachment = new AttachmentBuilder(Buffer.from(result, 'utf8'), { name: 'spartan-result.txt' });
    await interaction.reply({
      content: `${label} is attached in a private text file.`,
      files: [attachment],
      ephemeral: true
    });
    return;
  }
  await interaction.reply({
    content: `${label}\n${result}`,
    ephemeral: true,
    allowedMentions: { parse: [] }
  });
}

export const binaryCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('binary')
    .setDescription('Convert text to binary or binary back to text.')
    .addStringOption(option => option
      .setName('message')
      .setDescription('Text or a sequence of 8-bit binary bytes.')
      .setMinLength(1)
      .setMaxLength(1_800)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'binary', 5_000)) return;
    try {
      const { result, decoded } = convertBinary(interaction.options.getString('message', true));
      if (!result) throw new Error('The converted output is empty.');
      await replyWithTextOutput(interaction, decoded ? 'Decoded text:' : 'Binary:', result);
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'The input could not be converted.',
        ephemeral: true
      });
    }
  }
};

function encryptionCommand(name: 'encrypt' | 'decrypt'): SpartianCommand {
  const command = new SlashCommandBuilder()
    .setName(name)
    .setDescription(name === 'encrypt' ? 'Encode or encrypt text.' : 'Decode or decrypt text.')
    .addStringOption(option => option
      .setName('method')
      .setDescription('The encoding or encryption method.')
      .addChoices(
        { name: 'Base64 (encoding only)', value: 'base64' },
        { name: 'Morse code', value: 'morse' },
        { name: 'Secret key (AES-256-GCM)', value: 'secret-key' }
      )
      .setRequired(true))
    .addStringOption(option => option
      .setName('text')
      .setDescription(name === 'encrypt' ? 'The text to encode or encrypt.' : 'The encoded or encrypted text.')
      .setMinLength(1)
      .setMaxLength(6_000)
      .setRequired(true))
    .addStringOption(option => option
      .setName('key')
      .setDescription('Required for secret-key encryption; never shared or stored.')
      .setMinLength(8)
      .setMaxLength(256));
  return {
    data: command,
    async execute(interaction) {
      if (!await enforceCommandCooldown(interaction, name, 5_000)) return;
      const method = interaction.options.getString('method', true);
      const text = interaction.options.getString('text', true);
      const key = interaction.options.getString('key') ?? undefined;
      try {
        const result = name === 'encrypt'
          ? encryptText(method, text, key)
          : decryptText(method, text, key);
        await replyWithTextOutput(interaction, name === 'encrypt' ? 'Result:' : 'Decoded text:', result);
      } catch (error) {
        await interaction.reply({
          content: error instanceof Error ? error.message : 'The operation could not be completed.',
          ephemeral: true
        });
      }
    }
  };
}

export const encryptCommand = encryptionCommand('encrypt');
export const decryptCommand = encryptionCommand('decrypt');

export const totpCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('2fa')
    .setDescription('Generate a private TOTP code from a Base32 secret.')
    .addStringOption(option => option
      .setName('secret')
      .setDescription('Base32 authenticator secret. Never share this with anyone.')
      .setMinLength(16)
      .setMaxLength(128)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, '2fa', 5_000)) return;
    try {
      const { code, secondsRemaining } = generateTotp(interaction.options.getString('secret', true));
      await interaction.reply({
        content: `Your current TOTP code is **${code}** (expires in ${secondsRemaining}s).\n**Sensitive:** do not share this code or your authenticator secret. SPARTAN does not store or log your secret.`,
        ephemeral: true
      });
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'A TOTP code could not be generated.',
        ephemeral: true
      });
    }
  }
};

export const figletCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('figlet')
    .setDescription('Render text as FIGlet ASCII art.')
    .addStringOption(option => option
      .setName('text')
      .setDescription('Text to render.')
      .setMinLength(1)
      .setMaxLength(100)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'figlet', 5_000)) return;
    try {
      const art = figlet.textSync(interaction.options.getString('text', true), { font: 'Standard' });
      if (!art || art.length > 20_000) throw new Error('The FIGlet output is too long to display.');
      await replyWithTextOutput(interaction, 'FIGlet output:', art);
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'FIGlet could not render that text.',
        ephemeral: true
      });
    }
  }
};

function makeMathCommand(name: 'math' | 'calc'): SpartianCommand {
  return {
    data: new SlashCommandBuilder()
      .setName(name)
      .setDescription('Safely evaluate a mathematical expression without executing code.')
      .addStringOption(option => option
        .setName('expression')
        .setDescription('Arithmetic expression using numbers, operators, parentheses, or math functions.')
        .setMinLength(1)
        .setMaxLength(256)
        .setRequired(true)),
    async execute(interaction) {
      if (!await enforceCommandCooldown(interaction, name, 3_000)) return;
      try {
        const result = evaluateMathExpression(interaction.options.getString('expression', true));
        const formatted = Number(result.toPrecision(12)).toString();
        await interaction.reply({ content: `Result: **${formatted}**`, ephemeral: true });
      } catch (error) {
        await interaction.reply({
          content: error instanceof Error ? error.message : 'The expression could not be evaluated.',
          ephemeral: true
        });
      }
    }
  };
}

export const mathCommand = makeMathCommand('math');
export const calcCommand = makeMathCommand('calc');

export const qrCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('qr')
    .setDescription('Generate a QR code locally for a supported data type.')
    .addSubcommand(subcommand => subcommand
      .setName('crypto')
      .setDescription('Create a QR code for a cryptocurrency address.')
      .addStringOption(option => option
        .setName('network')
        .setDescription('Cryptocurrency network.')
        .addChoices(...cryptoNetworks.map(({ value, name }) => ({ name, value })))
        .setRequired(true))
      .addStringOption(option => option
        .setName('addy')
        .setDescription('Cryptocurrency address.')
        .setMinLength(12)
        .setMaxLength(128)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('esewa')
      .setDescription('Create an eSewa payment QR code.')
      .addStringOption(option => option
        .setName('number')
        .setDescription('eSewa phone or account number (8–15 digits).')
        .setMinLength(8)
        .setMaxLength(15)
        .setRequired(true))
      .addStringOption(option => option
        .setName('fullname')
        .setDescription('Recipient full name.')
        .setMinLength(1)
        .setMaxLength(100)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('paypal')
      .setDescription('Create a PayPal.Me QR code.')
      .addStringOption(option => option
        .setName('ppid')
        .setDescription('PayPal.Me name or account email.')
        .setMinLength(1)
        .setMaxLength(50)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('text')
      .setDescription('Create a QR code with custom text.')
      .addStringOption(option => option
        .setName('txt')
        .setDescription('Text to encode (up to 2000 characters).')
        .setMinLength(1)
        .setMaxLength(2_000)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('upi')
      .setDescription('Create a UPI QR code with optional amount and note.')
      .addStringOption(option => option
        .setName('upi_id')
        .setDescription('UPI ID, for example name@bank.')
        .setMinLength(4)
        .setMaxLength(25)
        .setRequired(true))
      .addNumberOption(option => option
        .setName('amount')
        .setDescription('Optional amount in INR.')
        .setMinValue(0.01)
        .setMaxValue(1_000_000_000))
      .addStringOption(option => option
        .setName('note')
        .setDescription('Optional payment note.')
        .setMaxLength(100)))
    .addSubcommand(subcommand => subcommand
      .setName('url')
      .setDescription('Create a QR code with a URL.')
      .addStringOption(option => option
        .setName('url')
        .setDescription('HTTP or HTTPS URL.')
        .setMinLength(8)
        .setMaxLength(2_000)
        .setRequired(true))),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'qr', 5_000)) return;
    try {
      const subcommand = interaction.options.getSubcommand();
      let payload: string;
      if (subcommand === 'crypto') {
        payload = buildQrPayload({
          type: 'crypto',
          network: interaction.options.getString('network', true),
          address: interaction.options.getString('addy', true)
        });
      } else if (subcommand === 'esewa') {
        payload = buildQrPayload({
          type: 'esewa',
          number: interaction.options.getString('number', true),
          fullname: interaction.options.getString('fullname', true)
        });
      } else if (subcommand === 'paypal') {
        payload = buildQrPayload({
          type: 'paypal',
          ppid: interaction.options.getString('ppid', true)
        });
      } else if (subcommand === 'text') {
        payload = buildQrPayload({
          type: 'text',
          text: interaction.options.getString('txt', true)
        });
      } else if (subcommand === 'upi') {
        const amount = interaction.options.getNumber('amount') ?? undefined;
        const note = interaction.options.getString('note') ?? undefined;
        payload = buildQrPayload({
          type: 'upi',
          upiId: interaction.options.getString('upi_id', true),
          ...(amount === undefined ? {} : { amount }),
          ...(note === undefined ? {} : { note })
        });
      } else if (subcommand === 'url') {
        payload = buildQrPayload({
          type: 'url',
          url: interaction.options.getString('url', true)
        });
      } else {
        throw new Error('That QR code type is not supported.');
      }
      await replyWithQr(interaction, payload);
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'The QR code could not be generated.',
        ephemeral: true
      });
    }
  }
};

export const sanitizeUrlCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('sanitize-url')
    .setDescription('Remove tracking parameters from an HTTP or HTTPS URL.')
    .addStringOption(option => option
      .setName('url')
      .setDescription('The URL to clean.')
      .setMinLength(8)
      .setMaxLength(2_000)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'sanitize-url', 5_000)) return;
    try {
      const result = sanitizeUrl(interaction.options.getString('url', true));
      const message = result.removed.length
        ? `Removed tracking parameters: ${result.removed.join(', ')}\n${result.url}`
        : `No tracking parameters found.\n${result.url}`;
      await interaction.reply({ content: message, ephemeral: true, allowedMentions: { parse: [] } });
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'The URL could not be sanitized.',
        ephemeral: true
      });
    }
  }
};

export const queryLinkCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('query-link')
    .setDescription('Create a search link for a supported service.')
    .addStringOption(option => option
      .setName('engine')
      .setDescription('The service to search.')
      .addChoices(
        { name: 'Google', value: 'google' },
        { name: 'Bing', value: 'bing' },
        { name: 'DuckDuckGo', value: 'duckduckgo' },
        { name: 'YouTube', value: 'youtube' },
        { name: 'Reddit', value: 'reddit' },
        { name: 'GitHub', value: 'github' },
        { name: 'Wikipedia', value: 'wikipedia' }
      )
      .setRequired(true))
    .addStringOption(option => option
      .setName('query')
      .setDescription('The search terms.')
      .setMinLength(1)
      .setMaxLength(200)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'query-link', 5_000)) return;
    try {
      const url = buildQueryUrl(
        interaction.options.getString('engine', true),
        interaction.options.getString('query', true)
      );
      await interaction.reply({ content: url, ephemeral: true });
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'The search link could not be created.',
        ephemeral: true
      });
    }
  }
};

export const tinyUrlCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('tinyurl')
    .setDescription('Shorten an HTTP or HTTPS URL using TinyURL.')
    .addStringOption(option => option
      .setName('url')
      .setDescription('The URL to shorten.')
      .setMinLength(8)
      .setMaxLength(2_000)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'tinyurl', 15_000)) return;
    let requestUrl: string;
    try {
      requestUrl = buildTinyUrlRequest(interaction.options.getString('url', true));
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'Enter a valid URL.',
        ephemeral: true
      });
      return;
    }

    let response: Response;
    try {
      response = await fetch(requestUrl, {
        headers: { Accept: 'text/plain' },
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      await interaction.reply({
        content: 'TinyURL could not be reached. Please try again later.',
        ephemeral: true
      });
      return;
    }
    if (!response.ok) {
      await interaction.reply({
        content: `TinyURL returned an error (HTTP ${response.status}). Please try again later.`,
        ephemeral: true
      });
      return;
    }

    let shortened: string;
    try {
      shortened = (await response.text()).trim();
    } catch {
      await interaction.reply({
        content: 'TinyURL returned an unreadable response. Please try again later.',
        ephemeral: true
      });
      return;
    }
    try {
      const shortenedUrl = parseWebUrl(shortened);
      if (shortenedUrl.hostname !== 'tinyurl.com') throw new Error('Unexpected shortening-service response.');
      await interaction.reply({ content: shortenedUrl.toString(), ephemeral: true });
    } catch {
      await interaction.reply({
        content: 'TinyURL returned an invalid short link. Please try again later.',
        ephemeral: true
      });
    }
  }
};

export const thumbnailCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('thumbnail')
    .setDescription('Show the thumbnail for a YouTube video.')
    .addStringOption(option => option
      .setName('link')
      .setDescription('The YouTube video URL.')
      .setMinLength(8)
      .setMaxLength(2_000)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'thumbnail', 5_000)) return;
    try {
      const id = parseYouTubeVideoId(interaction.options.getString('link', true));
      const imageUrl = `https://img.youtube.com/vi/${id}/maxresdefault.jpg`;
      const embed = new EmbedBuilder()
        .setColor(blue)
        .setTitle('YouTube video thumbnail')
        .setImage(imageUrl)
        .setURL(`https://www.youtube.com/watch?v=${id}`);
      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'A thumbnail could not be retrieved.',
        ephemeral: true
      });
    }
  }
};

export const enlargeCommand: SpartianCommand = {
  data: new SlashCommandBuilder()
    .setName('enlarge')
    .setDescription('Open a custom emoji at high resolution.')
    .addStringOption(option => option
      .setName('emoji')
      .setDescription('A custom emoji mention or 17–20 digit emoji ID.')
      .setMinLength(17)
      .setMaxLength(64)
      .setRequired(true)),
  async execute(interaction) {
    if (!await enforceCommandCooldown(interaction, 'enlarge', 5_000)) return;
    try {
      const imageUrl = enlargeEmojiUrl(interaction.options.getString('emoji', true));
      const embed = new EmbedBuilder()
        .setColor(blue)
        .setTitle('Enlarged custom emoji')
        .setImage(imageUrl)
        .setDescription(`[Open or download the 1024px image](${imageUrl})`);
      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      await interaction.reply({
        content: error instanceof Error ? error.message : 'The emoji could not be enlarged.',
        ephemeral: true
      });
    }
  }
};
