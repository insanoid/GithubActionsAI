interface CacheEntry<T> {
	data: T;
	expiresAt: number;
}

export class ResponseCache {
	private store = new Map<string, CacheEntry<unknown>>();

	get<T>(key: string): T | undefined {
		const entry = this.store.get(key);
		if (!entry) return undefined;
		if (Date.now() > entry.expiresAt) {
			this.store.delete(key);
			return undefined;
		}
		return entry.data as T;
	}

	set<T>(key: string, data: T, ttlMs: number): void {
		this.store.set(key, {
			data,
			expiresAt: Date.now() + ttlMs,
		});
	}

	invalidatePrefix(prefix: string): void {
		for (const key of this.store.keys()) {
			if (key.startsWith(prefix)) {
				this.store.delete(key);
			}
		}
	}

	clear(): void {
		this.store.clear();
	}
}
