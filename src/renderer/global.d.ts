import type { SnapTransApi } from "../preload/index";

declare global {
  interface Window {
    snaptrans: SnapTransApi;
  }
}

export {};
