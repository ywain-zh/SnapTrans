import type { SnapTransApi } from "./bridge/contract";
declare global { interface Window { snaptrans: SnapTransApi; } }
export {};
