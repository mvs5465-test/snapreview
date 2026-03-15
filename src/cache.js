export class TtlCache {
  constructor(ttlMs, maxSize = 1000) {
    this.ttlMs = ttlMs;
    this.maxSize = Number.isFinite(maxSize) && maxSize > 0 ? Math.floor(maxSize) : 1000;
    this.values = new Map();
  }

  get(key) {
    const entry = this.values.get(key);
    if (!entry) {
      return null;
    }

    if (entry.expiresAt <= Date.now()) {
      this.values.delete(key);
      return null;
    }

    this.values.delete(key);
    this.values.set(key, entry);
    return entry.value;
  }

  set(key, value) {
    if (this.values.has(key)) {
      this.values.delete(key);
    }

    this.values.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs
    });

    this.evictExpired();

    while (this.values.size > this.maxSize) {
      const oldestKey = this.values.keys().next().value;
      if (oldestKey == null) {
        break;
      }

      this.values.delete(oldestKey);
    }
  }

  evictExpired(now = Date.now()) {
    for (const [key, entry] of this.values) {
      if (entry.expiresAt > now) {
        continue;
      }

      this.values.delete(key);
    }
  }
}
