import type http from "node:http";

/** Allows short bursts, then a steady rate. */
export class Bucket {
  private left: number;
  private at = Date.now();
  constructor(private size: number, private perSecond: number) {
    this.left = size;
  }
  take() {
    const now = Date.now();
    this.left = Math.min(this.size, this.left + ((now - this.at) / 1000) * this.perSecond);
    this.at = now;
    return this.left >= 1 && (this.left--, true);
  }
}

/** One bucket for each visitor. */
export function perVisitor(size: number, perSecond: number) {
  const buckets = new Map<string, Bucket>();
  return (ip: string) => {
    if (buckets.size > 5000) buckets.clear();
    let b = buckets.get(ip);
    if (!b) buckets.set(ip, (b = new Bucket(size, perSecond)));
    return b.take();
  };
}

/** On Cloudflare every visitor arrives through the same proxy, which alone can say who is behind it. */
export function visitor(req: http.IncomingMessage): string {
  const via = process.env.SOMEWHERE_BEHIND_CLOUDFLARE ? req.headers["cf-connecting-ip"] : undefined;
  return String(via ?? req.socket.remoteAddress ?? "");
}
