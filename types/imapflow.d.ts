declare module "imapflow" {
  // Minimal surface used by lib/mail.
  export class ImapFlow {
    constructor(opts: Record<string, unknown>);
    connect(): Promise<void>;
    logout(): Promise<void>;
    getMailboxLock(path: string): Promise<{ release(): void }>;
    search(query: Record<string, unknown>, opts?: Record<string, unknown>): Promise<number[] | false>;
    fetch(range: string, query: Record<string, unknown>, opts?: Record<string, unknown>): AsyncIterable<{ uid: number; source?: Buffer; envelope?: unknown }>;
    messageFlagsAdd(range: string, flags: string[], opts?: Record<string, unknown>): Promise<boolean>;
  }
}
