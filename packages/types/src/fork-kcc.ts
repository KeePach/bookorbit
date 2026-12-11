/** Fork-only: converting comics with KCC (Kindle Comic Converter) from inside BookOrbit. */

import type { BookSelectionPayload } from "./book-selection";

export type KccOptionKind = "bool" | "int" | "float" | "str";

/** One option exactly as KCC's own command-line parser defines it. */
export interface KccOptionDef {
  dest: string;
  flags: string[];
  kind: KccOptionKind;
  default: boolean | number | string | null;
  help: string;
}

export interface KccOptionGroup {
  title: string;
  options: KccOptionDef[];
}

export interface KccProfile {
  code: string;
  label: string;
}

export interface KccStatus {
  configured: boolean;
  reachable: boolean;
  version: string | null;
  error: string | null;
}

export interface KccOptionSchema {
  version: string | null;
  groups: KccOptionGroup[];
  profiles: KccProfile[];
  /** Options BookOrbit sets itself (output, format, splitting, deleting the source...). Never in a preset. */
  managed: string[];
}

export type KccOptionValues = Record<string, boolean | number | string>;

export interface KccPreset {
  id: number;
  name: string;
  options: KccOptionValues;
  createdAt: string;
  updatedAt: string;
}

export interface KccPresetInput {
  name: string;
  options: KccOptionValues;
}

export type KccConvertMode = "replace" | "keep";

export interface KccConvertCheck {
  bookId: number;
  fileName: string;
  format: string | null;
  /** Page names inside the CBZ show KCC already processed it. */
  alreadyConverted: boolean;
  canReplace: boolean;
  replaceBlockedReason: string | null;
  canKeep: boolean;
  keepBlockedReason: string | null;
  keepCopyName: string;
  keepCopyExists: boolean;
}

export interface KccConvertRequest {
  mode: KccConvertMode;
  presetId?: number;
  options?: KccOptionValues;
  /** Convert even though the file looks converted, or the _kcc copy already exists. */
  force?: boolean;
  /** Pages to leave out of the result, 0-based in the comic reader's order. One book only. */
  removePages?: number[];
}

/** The Convert dialog's Pages tab: only formats the comic reader lists (CBZ, CBR, CB7). */
export interface KccPagesInfo {
  supported: boolean;
  /** Why pages can't be chosen, e.g. for a PDF. */
  reason: string | null;
  pageCount: number;
  /** Changes whenever the book's file does (e.g. after a Replace), so thumbnails aren't stale. */
  version: string;
}

export interface KccBatchConvertRequest extends KccConvertRequest {
  /** The same selection the other bulk actions send: picked ids, or "all matching" a query. */
  selection: BookSelectionPayload;
}

export interface KccBatchSkip {
  bookId: number;
  title: string | null;
  reason: string;
}

export interface KccBatchConvertResult {
  jobs: KccConvertJob[];
  skipped: KccBatchSkip[];
}

export type KccJobState = "queued" | "running" | "done" | "failed";

export interface KccConvertJob {
  id: string;
  bookId: number;
  /** The book's title when the conversion started. */
  title: string;
  mode: KccConvertMode;
  state: KccJobState;
  error: string | null;
  /** File name of the result in the book's folder (after the rename, for Replace). */
  outputName: string | null;
  /** The conversion worked but something after it didn't, such as the rename. */
  warning: string | null;
  /** Preset options KCC no longer knows; they were left out. */
  ignoredOptions: string[];
  /** How many pages were left out of the result. */
  removedPages: number;
  createdAt: string;
  finishedAt: string | null;
  /** Last change of state; `GET jobs?since=` returns jobs changed after a time. */
  updatedAt: string;
  /** A conversion a KOReader device asked for, just for its download (the library is not changed). */
  forDevice?: boolean;
  /** For a device's conversion: the device has downloaded the result (it is gone from the server). */
  sentToDevice?: boolean;
}

export interface KccJobList {
  jobs: KccConvertJob[];
  /** Pass back as `since` to get only what changed. */
  serverTime: string;
  /** Changes when BookOrbit restarts, which forgets every conversion. */
  bootId: string;
}

/**
 * A conversion a KOReader device asked for, just for its own download: the result is sent to the
 * device and then deleted; nothing in the library changes. Listed with the web conversions (marked
 * `forDevice`) so the web shows it running.
 */
export interface KccDeviceJob {
  id: string;
  bookId: number;
  title: string;
  state: KccJobState;
  error: string | null;
  /** The name the device saves it under: the book's file name, as a CBZ. Set when done. */
  fileName: string | null;
  sizeBytes: number | null;
  /** Done and still waiting on the server to be downloaded. */
  ready: boolean;
}

export interface KccDevicePresets {
  /** KCC is set up and answers. */
  available: boolean;
  presets: { id: number; name: string }[];
}
