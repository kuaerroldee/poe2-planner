import type { CredentialKind, CredentialSource } from "../../shared/setup-api";

export interface EncryptionAdapter {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

type Values = Partial<Record<CredentialKind, string>>;
export type CredentialUpdates = Partial<Record<CredentialKind, string | null>>;
export type EncryptedCredentials = Values;

const CREDENTIAL_KINDS = ["poeSession", "discordWebhook"] as const;

export function createCredentialStore(encryption: EncryptionAdapter, overrides: Values) {
  return {
    available: () => encryption.isEncryptionAvailable(),
    source(values: EncryptedCredentials, kind: CredentialKind): CredentialSource {
      if (overrides[kind]) return "developer";
      return values[kind] ? "stored" : "missing";
    },
    get(values: EncryptedCredentials, kind: CredentialKind): string | undefined {
      const override = overrides[kind];
      if (override) return override;
      const encrypted = values[kind];
      if (!encrypted) return undefined;
      if (!encryption.isEncryptionAvailable()) throw new Error("OS credential storage is unavailable.");
      try {
        return encryption.decryptString(Buffer.from(encrypted, "base64"));
      } catch {
        throw new Error("Could not unlock the saved credential. Replace it in Setup.");
      }
    },
    update(values: EncryptedCredentials, updates: CredentialUpdates): EncryptedCredentials {
      const next = { ...values };
      for (const kind of CREDENTIAL_KINDS) {
        const value = updates[kind];
        if (value === undefined) continue;
        if (overrides[kind]) throw new Error("Remove the developer override before editing this credential.");
        if (value === null) {
          delete next[kind];
          continue;
        }
        if (!encryption.isEncryptionAvailable()) throw new Error("OS credential storage is unavailable.");
        try {
          next[kind] = encryption.encryptString(value).toString("base64");
        } catch {
          throw new Error("Could not encrypt the credential.");
        }
      }
      return next;
    }
  };
}
