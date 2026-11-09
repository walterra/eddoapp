import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface TokenCipher {
  encrypt(token: string, accountId: string): string;
  decrypt(encrypted: string, accountId: string): string;
}

/** Encrypts refresh tokens with account-bound authenticated encryption. */
export function createTokenCipher(encodedKey: string): TokenCipher {
  const key = Buffer.from(encodedKey, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encodedKey) {
    throw new Error('YouTube token encryption requires a base64-encoded 32-byte key');
  }
  return {
    encrypt(token, accountId) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', Uint8Array.from(key), Uint8Array.from(nonce));
      cipher.setAAD(new TextEncoder().encode(accountId));
      const encrypted = cipher.update(token, 'utf8', 'hex') + cipher.final('hex');
      return [
        'v1',
        nonce.toString('base64'),
        cipher.getAuthTag().toString('base64'),
        encrypted,
      ].join('.');
    },
    decrypt(encrypted, accountId) {
      const [version, nonce, tag, ciphertext, extra] = encrypted.split('.');
      if (version !== 'v1' || !nonce || !tag || !ciphertext || extra !== undefined) {
        throw new Error('Invalid encrypted YouTube token');
      }
      const decipher = createDecipheriv(
        'aes-256-gcm',
        Uint8Array.from(key),
        Uint8Array.from(Buffer.from(nonce, 'base64')),
      );
      decipher.setAAD(new TextEncoder().encode(accountId));
      decipher.setAuthTag(Uint8Array.from(Buffer.from(tag, 'base64')));
      return decipher.update(ciphertext, 'hex', 'utf8') + decipher.final('utf8');
    },
  };
}
