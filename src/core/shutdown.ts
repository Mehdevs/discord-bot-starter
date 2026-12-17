import type { Logger } from './logger.js';

export type ShutdownStep = { name: string; run: () => unknown };

export function createShutdown(
  steps: ShutdownStep[],
  logger: Pick<Logger, 'info' | 'error' | 'warn'>,
  exit: (code: number) => void = (code) => process.exit(code),
  timeoutMs = 10_000,
) {
  let running: Promise<void> | null = null;

  return function shutdown(reason: string): Promise<void> {
    if (running) return running;
    logger.info({ reason }, 'Shutting down');
    const timer = setTimeout(() => {
      logger.warn({ timeoutMs }, 'Shutdown timed out, forcing exit');
      exit(1);
    }, timeoutMs);
    timer.unref?.();

    running = (async () => {
      let code = 0;
      for (const step of steps) {
        try {
          await step.run();
        } catch (error) {
          code = 1;
          logger.error({ err: error, step: step.name }, 'Shutdown step failed');
        }
      }
      clearTimeout(timer);
      exit(code);
    })();
    return running;
  };
}
