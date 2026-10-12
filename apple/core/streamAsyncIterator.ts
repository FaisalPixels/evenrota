/**
 * iOS 26 WebKit has ReadableStream readers but no async iteration. pdf.js
 * 6.3.289 (including its legacy build) iterates text/decompression streams.
 * Install only the missing API, before pdf.js in BOTH worker realms.
 * No library code is copied and no dependency is added.
 * Semantics: https://streams.spec.whatwg.org/#rs-asynciterator
 */
export function installStreamAsyncIterator(): void {
  const prototype = ReadableStream.prototype;
  function values<T>(this: ReadableStream<T>, options?: { preventCancel?: boolean }): AsyncIterableIterator<T> {
    const reader = this.getReader();
    const preventCancel = Boolean(options?.preventCancel);
    let finished = false;
    let pending: Promise<unknown> = Promise.resolve();
    const release = (): void => {
      finished = true;
      reader.releaseLock();
    };
    // Async iterator operations are ordered, including return() after a
    // pending next(). Recover the queue on rejection, but reject that call.
    const enqueue = <R>(operation: () => Promise<R>): Promise<R> => {
      const result = pending.then(operation);
      pending = result.then(() => undefined, () => undefined);
      return result;
    };
    return {
      next: () => enqueue(async () => {
        if (finished) return { done: true, value: undefined };
        try {
          const result = await reader.read();
          if (result.done) release();
          return result;
        } catch (error) {
          release();
          throw error;
        }
      }),
      return: (value?: T) => enqueue(async () => {
        if (!finished) {
          // Release immediately after initiating cancel, even if cancel
          // rejects or is still pending (the Streams Standard's order).
          const cancelled = preventCancel ? Promise.resolve() : reader.cancel(value);
          release();
          await cancelled;
        }
        return { done: true, value };
      }),
      [Symbol.asyncIterator]() { return this; },
    };
  }
  if (typeof prototype.values !== 'function') {
    Object.defineProperty(prototype, 'values', { value: values, writable: true, configurable: true });
  }
  if (typeof prototype[Symbol.asyncIterator] !== 'function') {
    Object.defineProperty(prototype, Symbol.asyncIterator, {
      value: prototype.values, writable: true, configurable: true,
    });
  }
}

installStreamAsyncIterator();
