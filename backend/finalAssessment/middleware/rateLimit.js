/**
 * Tiny in-memory rate limiter (no extra package). For several servers behind
 * a load balancer, swap for express-rate-limit + a Redis store.
 */
'use strict';

function rateLimit({ windowMs = 60000, max = 60, key = (req) => req.ip } = {}) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs);
  if (timer.unref) timer.unref();
  return function limiter(req, res, next) {
    const k = key(req);
    const now = Date.now();
    let h = hits.get(k);
    if (!h || h.reset < now) {
      h = { count: 0, reset: now + windowMs };
      hits.set(k, h);
    }
    h.count += 1;
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ message: 'Too many requests. Please try again shortly.' });
    }
    return next();
  };
}

module.exports = { rateLimit };
