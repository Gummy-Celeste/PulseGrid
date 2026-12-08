// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    // interface Error {}
    // interface Locals {}
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }

  /** View Transitions API（Chromium / Safari 18+）。TS DOM lib 在部分版本中尚未收录。 */
  interface Document {
    startViewTransition?: (cb: () => void | Promise<void>) => { finished: Promise<void>; ready: Promise<void> };
  }
}

export {};
