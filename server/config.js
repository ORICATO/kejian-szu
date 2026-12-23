import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const publicDir = resolve(root, 'public');
export const sampleDir = resolve(root, 'server/db/photos');
export const dataDir = resolve(process.env.DATA_DIR || resolve(root, 'data'));
export const settings = {
  studentNo: /^\d{8,12}$/,
  maxAvatar: 2 * 1024 * 1024,
  maxImage: 5 * 1024 * 1024,
  maxMedia: 9,
  batch: 10,
  maxPage: 50,
  sessionHours: 12,
  rememberHours: 7 * 24,
  history: 20,
  interestWeight: 3,
  historyCap: 3,
  suggestions: 5,
};
