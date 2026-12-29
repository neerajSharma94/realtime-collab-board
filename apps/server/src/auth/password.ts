import { hash, verify } from '@node-rs/argon2';

// OWASP-recommended argon2id parameters (19 MiB, 2 iterations).
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false;
  }
}

/** A real hash to verify against when the user doesn't exist, so timing doesn't leak account existence. */
export const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$nT5afFdXJlk6uTdQe3NbvA$fCnIyY945ksShSvtGsMqeWiuRt5sTtmYby85b329kwc';
