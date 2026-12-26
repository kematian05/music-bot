import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = process.env.DATA_DIR ?? 'data';

export function loadJson<T>(file: string, fallback: T): T {
  try {
    const path = join(DIR, file);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback;
  } catch (e) {
    console.error(`could not read ${file}:`, (e as Error).message);
    return fallback;
  }
}

/** Writes atomically so a crash mid-write cannot corrupt the file. */
export function saveJson(file: string, data: unknown): void {
  mkdirSync(DIR, { recursive: true });
  const path = join(DIR, file);
  writeFileSync(`${path}.tmp`, JSON.stringify(data));
  renameSync(`${path}.tmp`, path);
}
