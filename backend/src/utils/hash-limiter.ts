import { HttpError } from './http-error.js';

// argon2 runs on libuv's thread pool (4 threads by default). Without a cap a flood of
// login/register requests builds an unbounded queue and real users wait for seconds.
// Here at most MAX_RUNNING hashes run at once and at most MAX_WAITING wait; the rest get 503 right away.
const MAX_RUNNING = 4;
const MAX_WAITING = 16;

let running = 0;
const waiting: Array<() => void> = [];

export async function withHashSlot<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) {
      throw new HttpError(503, 'Сервер зараз перевантажений, спробуйте за кілька секунд');
    }
    // The slot is handed over by the finishing task, so `running` stays the same
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    running++;
  }

  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
