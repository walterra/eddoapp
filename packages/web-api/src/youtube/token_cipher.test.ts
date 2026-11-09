import { describe, expect, it } from 'vitest';

import { createTokenCipher } from './token_cipher';

const key = Buffer.alloc(32, 7).toString('base64');

describe('YouTube token encryption', () => {
  it('round trips Unicode tokens with randomized authenticated ciphertext', () => {
    const cipher = createTokenCipher(key);
    const encrypted = cipher.encrypt('secret-🔑', 'user_alice');
    expect(encrypted).not.toContain('secret');
    expect(encrypted).not.toBe(cipher.encrypt('secret-🔑', 'user_alice'));
    expect(cipher.decrypt(encrypted, 'user_alice')).toBe('secret-🔑');
    expect(() => cipher.decrypt(encrypted, 'user_bob')).toThrow();
    expect(() =>
      createTokenCipher(Buffer.alloc(32, 8).toString('base64')).decrypt(encrypted, 'user_alice'),
    ).toThrow();
  });

  it.each(['', 'invalid', Buffer.alloc(16).toString('base64'), `${key}\n`])(
    'rejects invalid keys',
    (value) => {
      expect(() => createTokenCipher(value)).toThrow('32-byte key');
    },
  );

  it('rejects modified ciphertext and invalid envelopes', () => {
    const cipher = createTokenCipher(key);
    const encrypted = cipher.encrypt('secret', 'user_alice');
    const tampered = `${encrypted.slice(0, -1)}${encrypted.endsWith('0') ? '1' : '0'}`;
    expect(() => cipher.decrypt(tampered, 'user_alice')).toThrow();
    for (const input of ['v2.a.b.c', 'v1.a.b', 'v1.a.b.c.extra', 'v1...']) {
      expect(() => cipher.decrypt(input, 'user_alice')).toThrow();
    }
  });
});
