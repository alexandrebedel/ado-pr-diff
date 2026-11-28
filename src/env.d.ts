declare const __DEV__: boolean;

declare var __adoPrDiffMain: boolean | undefined;

declare module '*.css' {
  const css: string;
  export default css;
}

declare module 'virtual:worker-source' {
  const source: string;
  export default source;
}
