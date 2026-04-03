/// <reference types="vite/client" />

declare module '@fontsource-variable/inter';
declare module '@fontsource-variable/playfair-display';

declare module '*.md' {
  export const title: string
  export const html: string
}
