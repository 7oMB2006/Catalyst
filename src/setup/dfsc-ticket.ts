import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { SetupError } from "./config.js";

export const issuePath = "/.well-known/dfsc-webui/issue";
export const redeemPath = "/.well-known/dfsc-webui/redeem";
const token = () => randomBytes(32).toString("base64url");
const encoded = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, "base64url").toString("base64url") === value;
const denied = () => new SetupError(403, "Open Catalyst from its DFSC plugin page.");

export class DfscTickets {
  private readonly nonces = new Map<string, number>();
  private readonly tickets = new Map<string, number>();
  private readonly sessions = new Map<string, number>();
  private readonly key: Buffer;

  constructor(private readonly instance: string, private readonly port: number, key: string) {
    if (!encoded(key)) throw denied();
    this.key = Buffer.from(key, "base64url");
  }

  private sign(data: unknown[]) {
    return createHmac("sha256", this.key).update(JSON.stringify(["local-ticket-v1", ...data])).digest();
  }

  private expire(now: number) {
    for (const entries of [this.nonces, this.tickets, this.sessions]) {
      for (const [id, expires] of entries) if (expires <= now) entries.delete(id);
    }
  }

  issue(req: IncomingMessage, { nonce, at, proof }: Record<string, unknown>) {
    const now = Date.now();
    this.expire(now);
    if (Object.keys(req.headers).some(name => name === "origin" || name.startsWith("sec-fetch-"))
      || !encoded(nonce) || typeof at !== "number" || !Number.isSafeInteger(at) || Math.abs(at - now) > 10_000
      || !encoded(proof) || this.nonces.has(nonce) || this.nonces.size >= 1024 || this.tickets.size >= 1024
      || !timingSafeEqual(this.sign(["issue", this.instance, this.port, nonce, at]), Buffer.from(proof, "base64url"))) throw denied();
    const ticket = token();
    this.nonces.set(nonce, at + 10_001);
    this.tickets.set(ticket, now + 30_000);
    return { ticket, proof: this.sign(["issued", nonce, ticket]).toString("base64url") };
  }

  redeem({ ticket }: Record<string, unknown>) {
    const now = Date.now();
    this.expire(now);
    if (!encoded(ticket) || !this.tickets.delete(ticket)) throw denied();
    const session = token();
    if (this.sessions.size >= 128) this.sessions.delete(this.sessions.keys().next().value!);
    this.sessions.set(session, now + 8 * 60 * 60 * 1000);
    return { session };
  }

  permits(session: unknown) {
    return encoded(session) && (this.sessions.get(session) ?? 0) > Date.now();
  }
}
