/** Rebuild a read-only query on transient connection failures during database wake-up. */
export function retryDatabaseRead<T>(read: () => PromiseLike<T>): Promise<T>;
