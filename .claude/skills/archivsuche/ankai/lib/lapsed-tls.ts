import { createHash, type X509Certificate } from "node:crypto";
import { request } from "node:https";
import { connect, type TLSSocket } from "node:tls";
import { fetchText, USER_AGENT } from "./http.ts";

const DAY = 86_400_000;
/** Longer than that is no oversight any more. */
const GRACE_DAYS = 90;

const keyHash = (cert: X509Certificate) => createHash("sha256").update(cert.publicKey.export({ type: "spki", format: "der" })).digest("base64");

/** Why a connection must not be used, or undefined when the only fault is the date and the key is the known one. */
export function refusal(c: { error: string | undefined; host: string; cert: X509Certificate | undefined; key: string; now: number }): string | undefined {
  if (!c.cert) return "kein Zertifikat";
  if (c.error !== undefined && c.error !== "CERT_HAS_EXPIRED") return c.error;
  if (!c.cert.checkHost(c.host)) return "das Zertifikat gilt für einen anderen Namen";
  if (keyHash(c.cert) !== c.key) return "unbekannter Schlüssel";
  if (c.now - Date.parse(c.cert.validTo) > GRACE_DAYS * DAY) return `seit mehr als ${GRACE_DAYS} Tagen abgelaufen`;
  return undefined;
}

function verified(url: URL, key: string, signal: AbortSignal): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    // The check is not dropped but moved to `refusal`, before a single byte of the request is sent.
    const socket = connect({ host: url.hostname, port: 443, servername: url.hostname, rejectUnauthorized: false });
    const stop = () => socket.destroy(signal.reason instanceof Error ? signal.reason : new Error("abgebrochen"));
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    socket.once("close", () => signal.removeEventListener("abort", stop));
    socket.once("error", reject);
    socket.once("secureConnect", () => {
      const error = socket.authorized ? undefined : String((socket.authorizationError as { code?: string } | undefined)?.code ?? socket.authorizationError);
      const reason = refusal({ error, host: url.hostname, cert: socket.getPeerX509Certificate(), key, now: Date.now() });
      if (!reason) return resolve(socket);
      socket.destroy();
      reject(new Error(`${url.hostname}: Zertifikat abgelehnt (${reason})`));
    });
  });
}

/**
 * A page of a site that forgot to renew its certificate. The normal, strict way comes first; only when the date is the fault is the
 * connection accepted, and only with the public key given here (SHA-256 of the SPKI, base64).
 */
export async function fetchLapsed(address: string, key: string, signal: AbortSignal): Promise<{ text: string; lapsed: boolean }> {
  try {
    return { text: await fetchText(address, signal), lapsed: false };
  } catch (error) {
    if ((error as { cause?: { code?: string } }).cause?.code !== "CERT_HAS_EXPIRED") throw error;
  }
  const url = new URL(address);
  const socket = await verified(url, key, signal);
  return new Promise((resolve, reject) => {
    const req = request(url, { createConnection: () => socket, signal, headers: { "user-agent": USER_AGENT } }, (res) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error(`${url.origin}${url.pathname} -> HTTP ${res.statusCode}`));
      }
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("error", reject);
      res.on("end", () => {
        socket.destroy();
        resolve({ text: Buffer.concat(chunks).toString("utf8"), lapsed: true });
      });
    });
    req.on("error", reject);
    req.end();
  });
}
