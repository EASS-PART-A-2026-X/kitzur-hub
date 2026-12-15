/** Constants of the Zoom transcript handoff (bookmarklet and import page). */

/**
 * The "send to Kitzur Hub" bookmarklet. It runs on a HIT Zoom recording page, reads the
 * transcript with the viewer's own Zoom session, and opens the Hub's import page with the
 * transcript in the URL fragment, which the browser never sends to any server.
 */
export const ZOOM_HANDOFF = {
  /** Fragment prefix; a new payload format gets a new version. */
  PREFIX: "v1.",
  /** Compression the bookmarklet applies before base64url (CompressionStream format). */
  COMPRESSION: "gzip",
  /** Host suffix of the Zoom pages the bookmarklet runs on. */
  ZOOM_HOST_SUFFIX: ".zoom.us",
  /** Zoom's play-info endpoint; it returns the transcript to a signed-in viewer. */
  INFO_PATH: "/nws/recording/1.0/play/info/",
  /** Performance entry type that lists the page's network requests. */
  RESOURCE_ENTRY: "resource",
  /** Window target of the import page: a new tab. */
  NEW_TAB: "_blank",
  /** The play-info request sends the viewer's Zoom cookies. */
  CREDENTIALS: "include",
  /** Bytes per String.fromCharCode call, under the engine's argument limit. */
  BASE64_CHUNK: 0x8000,
  /** Longest URL the bookmarklet opens: Chrome's limit is 2 MB, a 3 hour lecture is about 0.1 MB. */
  MAX_URL_CHARS: 2_000_000,
  /** Extension of the uploaded file: one of TRANSCRIPT_EXTENSIONS, read by the Zoom JSON parser. */
  FILE_EXTENSION: ".json",
  /** MIME type of that file. */
  FILE_TYPE: "application/json",
  /** File name when a recording has no topic (the backend titles a lecture from its topic). */
  FALLBACK_NAME: "zoom-recording",
  /** Characters a file name may not hold on common systems. */
  UNSAFE_NAME_CHARS: /[\\/:*?"<>|]+/g,
  /** URL scheme of a bookmark that runs code. */
  SCHEME: "javascript:",
} as const;
