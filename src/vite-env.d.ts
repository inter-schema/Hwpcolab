/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __HOP_VERSION__: string;

declare module "@wasm/rhwp.js" {
  export class HwpDocument {
    constructor(...args: any[]);
    static openWithPassword(data: Uint8Array, password: string): HwpDocument;
    static createEmpty(): HwpDocument;
    [key: string]: any;
  }
  export class HwpViewer {
    constructor(...args: any[]);
    [key: string]: any;
  }
  export function extractThumbnail(data: Uint8Array): any;
  export function init_panic_hook(): void;
  export function version(): string;
  export function initSync(module?: any): any;
  export default function init(moduleOrPath?: any): Promise<any>;
}
