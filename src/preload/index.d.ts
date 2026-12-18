import type { DesktopAPI } from '../shared/ipc';

declare global {
  interface Window {
    desktopApi: DesktopAPI;
  }
}

export {};
