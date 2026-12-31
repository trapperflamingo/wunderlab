// Chooses where data is kept for the host the app is running in:
// the desktop app (this computer), or the hosted prototype (Claude's storage).
// The phone app will add its own.
import type { StoragePort } from '../data/storage-port';
import { createClaudeStorage } from './claude/storage';
import { createDesktopStorage, isDesktopApp } from './desktop/storage';

export const platformStorage: StoragePort | null = isDesktopApp() ? createDesktopStorage() : createClaudeStorage();
