/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Address of the Team Hub. Leave unset and the Team Hub link is hidden. */
  readonly VITE_HUB_URL?: string;
  /** "true" shows meeting times, places and the Mentors row (default off). */
  readonly VITE_SHOW_MEETING_DETAILS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
