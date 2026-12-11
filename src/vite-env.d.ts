/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'true' when the build found a Mapillary token (vite.config.ts). The token itself never reaches the bundle. */
  readonly VITE_MAPILLARY_ENABLED?: string;
}
