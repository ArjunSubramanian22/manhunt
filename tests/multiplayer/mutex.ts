/**
 * Serializes critical sections that share a key.
 * Check-and-set game mutations have to run inside this lock.
 * A real adapter needs the same atomicity in the database (transaction or RPC),
 * because network awaits otherwise let two tags both pass the "not yet tagged" check.
 */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => T | Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(
      key,
      previous.then(
        () => gate,
        () => gate,
      ),
    );
    await previous;
    try {
      await Promise.resolve();
      return await fn();
    } finally {
      release();
    }
  }
}
