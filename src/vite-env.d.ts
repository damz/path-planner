/// <reference types="vite/client" />

declare module '@fontsource-variable/inter';
declare module '@fontsource-variable/playfair-display';

declare module '@micropython/micropython-webassembly-pyscript/micropython.mjs' {
  interface MicroPython {
    runPython(code: string): unknown
    registerJsModule(name: string, module: object): void
  }
  export function loadMicroPython(options: {
    url?: string
    linebuffer?: boolean
    stdout?: (line: string) => void
  }): Promise<MicroPython>
}

declare module '*.md' {
  export const title: string
  export const html: string
}
