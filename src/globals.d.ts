// Things the host page adds to window.
export {};

declare global {
  /** The app's version, from package.json (vite.config.ts puts it in). */
  const __APP_VERSION__: string;
  interface Window {
    /** Claude's hosted-page features (prototype only). */
    claude?: { use(name: string): Promise<unknown> };
    /** Self-check results, for tests. */
    WunderLabDebug?: unknown;
  }
}
