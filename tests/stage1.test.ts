import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCommands } from '../src/commands/index.js';
import {
  buildQrPayload,
  buildQueryUrl,
  buildTinyUrlRequest,
  convertBinary,
  createQrPng,
  decryptText,
  enlargeEmojiUrl,
  encryptText,
  evaluateMathExpression,
  figletCommand,
  generateTotp,
  parseYouTubeVideoId,
  sanitizeUrl,
  tinyUrlCommand
} from '../src/commands/stage1-tools.js';
import { calcCommand, qrCommand, totpCommand } from '../src/commands/stage1-tools.js';
import {
  avatarCommand,
  bannerCommand,
  decoCommand,
  decoSearchCommand,
  userInfoCommand
} from '../src/commands/utility.js';
import { createHelpEmbed } from '../src/commands/help.js';
import { enforceCommandCooldown } from '../src/commands/cooldowns.js';

let commandNames: string[];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeAll(async () => {
  process.env.DISCORD_TOKEN = 'test-token';
  process.env.CLIENT_ID = '12345678901234567';
  process.env.OWNER_IDS = '12345678901234567';
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'info';
  commandNames = (await loadCommands()).map(command => command.data.name);
});

describe('Stage 1 command registration', () => {
  it('registers every requested Stage 1 command once and stays within Discord limits', () => {
    const required = [
      'ping', 'avatar', 'banner', 'userinfo', 'deco', 'deco-search',
      'binary', 'encrypt', 'decrypt', '2fa', 'figlet', 'math', 'calc',
      'qr', 'sanitize-url', 'query-link', 'tinyurl', 'thumbnail', 'enlarge'
    ];
    expect(new Set(commandNames).size).toBe(commandNames.length);
    expect(commandNames).toEqual(expect.arrayContaining(required));
    expect(commandNames.length).toBeLessThanOrEqual(100);
    const definition = qrCommand.data.toJSON();
    expect(definition.options?.map(option => option.name)).toEqual([
      'crypto', 'esewa', 'paypal', 'text', 'upi', 'url'
    ]);
    expect(createHelpEmbed('tools').data.fields?.[0]?.value).toContain('/calc');
  });
});

describe('safe local tools', () => {
  it('encodes and decodes binary and UTF-8 text', () => {
    const encoded = convertBinary('Hi, SPARTAN!');
    expect(encoded.decoded).toBe(false);
    expect(convertBinary(encoded.result).result).toBe('Hi, SPARTAN!');
    expect(convertBinary('01001000 01101001')).toEqual({ result: 'Hi', decoded: true });
    expect(() => convertBinary('not binary'.repeat(30))).toThrow(/200 UTF-8 bytes/);
  });

  it('round-trips Base64, Morse, and authenticated AES-256-GCM text', () => {
    expect(decryptText('base64', encryptText('base64', 'hello ✓'))).toBe('hello ✓');
    expect(decryptText('morse', encryptText('morse', 'hello world'))).toBe('HELLO WORLD');

    const ciphertext = encryptText('secret-key', 'private message', 'a sufficiently long passphrase');
    expect(ciphertext).not.toContain('private message');
    expect(decryptText('secret-key', ciphertext, 'a sufficiently long passphrase')).toBe('private message');
    expect(() => decryptText('secret-key', ciphertext, 'a different passphrase')).toThrow(/wrong|altered/);
  });

  it('rejects invalid text encodings and unsupported crypto methods', () => {
    expect(() => decryptText('base64', 'not base64!')).toThrow(/base64/);
    expect(() => encryptText('secret-key', 'message')).toThrow(/requires a key/);
    expect(() => decryptText('unknown', 'text')).toThrow(/Choose/);
    expect(() => decryptText('morse', '/.-')).toThrow(/Morse/);
    expect(() => encryptText('morse', '!'.repeat(1200))).toThrow(/6000-character/);
  });

  it('generates a TOTP code matching the RFC 6238 test vector', () => {
    expect(generateTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toEqual({
      code: '287082',
      secondsRemaining: 1
    });
    expect(() => generateTotp('invalid-secret', 59_000)).toThrow(/Base32/);
  });

  it('evaluates arithmetic and named math functions without evaluating JavaScript', () => {
    expect(evaluateMathExpression('2 + 3 * (4 - 1)')).toBe(11);
    expect(evaluateMathExpression('2^3^2')).toBe(512);
    expect(evaluateMathExpression('sqrt(81) + sin(pi / 2)')).toBeCloseTo(10);
    expect(evaluateMathExpression('-2^2')).toBe(-4);
    expect(() => evaluateMathExpression('globalThis.process.exit()')).toThrow();
    expect(() => evaluateMathExpression('1 / 0')).toThrow(/zero/);
    expect(() => evaluateMathExpression('2 ** 3')).toThrow();
  });

  it('builds safe query links and strips tracking query parameters only', () => {
    expect(buildQueryUrl('github', 'spartan bot')).toBe('https://github.com/search?q=spartan%20bot');
    expect(() => buildQueryUrl('javascript', 'alert(1)')).toThrow(/Choose/);
    expect(sanitizeUrl('https://example.com/page?keep=1&utm_source=test&fbclid=abc#section')).toEqual({
      url: 'https://example.com/page?keep=1#section',
      removed: ['utm_source', 'fbclid']
    });
    expect(() => sanitizeUrl('javascript:alert(1)')).toThrow(/HTTP or HTTPS/);
  });

  it('validates public URL shortening targets and extracts supported YouTube video IDs', () => {
    expect(new URL(buildTinyUrlRequest('https://example.com/a')).hostname).toBe('tinyurl.com');
    expect(() => buildTinyUrlRequest('http://127.0.0.1/admin')).toThrow(/private-network/);
    expect(parseYouTubeVideoId('https://youtu.be/abcdefghijk')).toBe('abcdefghijk');
    expect(parseYouTubeVideoId('https://www.youtube.com/watch?v=abcdefghijk')).toBe('abcdefghijk');
    expect(() => parseYouTubeVideoId('https://example.com/watch?v=abcdefghijk')).toThrow(/YouTube/);
  });

  it('resolves custom emoji images at high resolution', () => {
    expect(enlargeEmojiUrl('<:party:12345678901234567>')).toBe(
      'https://cdn.discordapp.com/emojis/12345678901234567.png?size=1024&quality=lossless'
    );
    expect(enlargeEmojiUrl('<a:party:12345678901234567>')).toContain('.gif?');
    expect(() => enlargeEmojiUrl('not an emoji')).toThrow(/custom emoji/);
  });
});

describe('local QR generation', () => {
  it('builds all supported QR payloads with safely encoded recipient data', async () => {
    const requests = [
      { type: 'crypto', network: 'btc', address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT' },
      { type: 'esewa', number: '9812345678', fullname: 'A User & Co' },
      { type: 'paypal', ppid: 'a.user@example.com' },
      { type: 'text', text: 'hello world' },
      { type: 'upi', upiId: 'name@bank', amount: 12.5, note: 'Lunch & tea' },
      { type: 'url', url: 'https://example.com/pay?ref=a%26b' }
    ] as const;
    const payloads = requests.map(request => buildQrPayload(request));
    expect(payloads[0]).toBe('bitcoin:1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
    expect(JSON.parse(payloads[1]!)).toEqual({ eSewa_id: '9812345678', name: 'A User & Co' });
    expect(new URL(payloads[2]!).searchParams.get('recipient')).toBe('a.user@example.com');
    expect(new URL(payloads[4]!).searchParams.get('tn')).toBe('Lunch & tea');

    for (const payload of payloads) {
      const png = await createQrPng(payload);
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
  });

  it('rejects invalid or unsafe QR inputs', () => {
    expect(() => buildQrPayload({ type: 'crypto', network: 'unknown', address: 'not-an-address' })).toThrow(/supported/);
    expect(() => buildQrPayload({ type: 'esewa', number: '12x', fullname: 'Person' })).toThrow(/account number/);
    expect(() => buildQrPayload({ type: 'upi', upiId: 'not a UPI ID' })).toThrow(/UPI ID/);
    expect(() => buildQrPayload({ type: 'url', url: 'file:///etc/passwd' })).toThrow(/HTTP or HTTPS/);
  });
});

describe('command-level failure handling and private 2FA response', () => {
  it('serves avatar, banner, user-info, and decoration commands with profile data', async () => {
    const viewer = {
      id: 'stage1-profile-viewer',
      tag: 'Viewer#0001',
      displayAvatarURL: vi.fn().mockReturnValue('https://cdn.discordapp.com/avatars/viewer.png')
    };
    const selected = { id: '12345678901234567', tag: 'Target#0001' };
    const avatar = { ...selected, displayAvatarURL: vi.fn().mockReturnValue('https://cdn.discordapp.com/avatars/target.png') };
    const avatarReply = vi.fn().mockResolvedValue(undefined);
    await avatarCommand.execute({
      user: viewer,
      options: { getUser: vi.fn().mockReturnValue(avatar) },
      reply: avatarReply
    } as never);
    expect(avatarReply.mock.calls[0]?.[0]).toMatchObject({
      embeds: [expect.objectContaining({ data: expect.objectContaining({ image: { url: 'https://cdn.discordapp.com/avatars/target.png' } }) })]
    });

    const bannerTarget = { ...selected, bannerURL: vi.fn().mockReturnValue('https://cdn.discordapp.com/banners/target.png') };
    const bannerReply = vi.fn().mockResolvedValue(undefined);
    await bannerCommand.execute({
      user: viewer,
      options: { getUser: vi.fn().mockReturnValue(selected) },
      client: { users: { fetch: vi.fn().mockResolvedValue(bannerTarget) } },
      reply: bannerReply
    } as never);
    expect(bannerReply.mock.calls[0]?.[0]).toMatchObject({
      embeds: [expect.objectContaining({ data: expect.objectContaining({ image: { url: 'https://cdn.discordapp.com/banners/target.png' } }) })]
    });

    const userTarget = {
      ...selected,
      username: 'Target',
      displayName: 'Target',
      bot: false,
      createdTimestamp: 1_600_000_000_000,
      displayAvatarURL: vi.fn().mockReturnValue('https://cdn.discordapp.com/avatars/target.png'),
      bannerURL: vi.fn().mockReturnValue(null),
      accentColor: null
    };
    const userInfoReply = vi.fn().mockResolvedValue(undefined);
    await userInfoCommand.execute({
      user: viewer,
      options: { getUser: vi.fn().mockReturnValue(selected) },
      client: { users: { fetch: vi.fn().mockResolvedValue(userTarget) } },
      guild: null,
      reply: userInfoReply
    } as never);
    expect(userInfoReply).toHaveBeenCalledWith(expect.objectContaining({ embeds: [expect.any(Object)], ephemeral: true }));

    const decorationTarget = {
      ...selected,
      avatarDecorationURL: vi.fn().mockReturnValue('https://cdn.discordapp.com/avatar-decoration-presets/target.png')
    };
    const decoReply = vi.fn().mockResolvedValue(undefined);
    await decoCommand.execute({
      user: viewer,
      options: { getUser: vi.fn().mockReturnValue(selected) },
      client: { users: { fetch: vi.fn().mockResolvedValue(decorationTarget) } },
      reply: decoReply
    } as never);
    expect(decoReply).toHaveBeenCalledWith(expect.objectContaining({ embeds: [expect.any(Object)], ephemeral: true }));
  });

  it('renders FIGlet output instead of returning a placeholder', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    await figletCommand.execute({
      user: { id: 'stage1-figlet-success' },
      options: { getString: vi.fn().mockReturnValue('Hi') },
      reply
    } as never);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining('FIGlet output:'),
      ephemeral: true
    }));
  });

  it('reports TinyURL API failures privately', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = {
      user: { id: 'stage1-tinyurl-failure' },
      options: { getString: vi.fn().mockReturnValue('https://example.com') },
      reply
    };
    await tinyUrlCommand.execute(interaction as never);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringMatching(/TinyURL could not be reached/),
      ephemeral: true
    }));
  });

  it('renders decoration search results and reports catalog API errors', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          items: [{
            kind: 'Decoration',
            name: 'Cat Ears',
            sku: '1212569433839636530',
            image: 'https://cdn.discordapp.com/avatar-decoration-presets/cat.png'
          }]
        })
      })
      .mockResolvedValueOnce({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetch);

    const successfulReply = vi.fn().mockResolvedValue(undefined);
    await decoSearchCommand.execute({
      user: { id: 'stage1-deco-search-success' },
      options: { getString: vi.fn().mockReturnValue('cat ears') },
      reply: successfulReply
    } as never);
    expect(successfulReply).toHaveBeenCalledWith(expect.objectContaining({
      embeds: expect.arrayContaining([expect.any(Object)]),
      ephemeral: true
    }));

    const errorReply = vi.fn().mockResolvedValue(undefined);
    await decoSearchCommand.execute({
      user: { id: 'stage1-deco-search-error' },
      options: { getString: vi.fn().mockReturnValue('catalog-error-query') },
      reply: errorReply
    } as never);
    expect(errorReply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringMatching(/HTTP 503/),
      ephemeral: true
    }));
  });

  it('enforces user-scoped command cooldowns', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = { user: { id: 'stage1-cooldown' }, reply };
    expect(await enforceCommandCooldown(interaction as never, 'cooldown-test', 5_000)).toBe(true);
    expect(await enforceCommandCooldown(interaction as never, 'cooldown-test', 5_000)).toBe(false);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringMatching(/wait 5 seconds/),
      ephemeral: true
    }));
  });

  it('returns TOTP only in an ephemeral response and warns against sharing it', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = {
      user: { id: 'stage1-totp-private' },
      options: { getString: vi.fn().mockReturnValue('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ') },
      reply
    };
    await totpCommand.execute(interaction as never);
    const [response] = reply.mock.calls[0] as [{ content: string; ephemeral: boolean }];
    expect(response.ephemeral).toBe(true);
    expect(response.content).toContain('do not share');
    expect(response.content).toContain('SPARTAN does not store or log');
    expect(response.content).not.toContain('GEZDGNBVGY3TQOJQ');
  });

  it('returns a private validation error for executable input passed to /calc', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const interaction = {
      user: { id: 'stage1-calc-reject-code' },
      options: { getString: vi.fn().mockReturnValue('process.exit()') },
      reply
    };
    await calcCommand.execute(interaction as never);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringMatching(/Only numbers/),
      ephemeral: true
    }));
  });
});
