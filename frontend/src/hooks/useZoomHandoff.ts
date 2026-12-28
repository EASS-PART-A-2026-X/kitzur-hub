/**
 * The transcript the Zoom bookmarklet put in this page's URL fragment.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { queryKeys } from "../api/keys";
import { ZOOM_HANDOFF } from "../config/zoomHandoff";
import { decodeHandoff } from "../lib/zoomHandoff";

/**
 * Read a pending handoff fragment from sessionStorage, ignoring storage failures.
 *
 * @returns Stored fragment or empty string.
 */
function readStoredFragment(): string {
  try {
    return window.sessionStorage.getItem(ZOOM_HANDOFF.STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * Persist or clear the pending handoff fragment in sessionStorage.
 *
 * @param value Fragment to save, or empty string to remove it.
 */
function writeStoredFragment(value: string): void {
  try {
    if (value) window.sessionStorage.setItem(ZOOM_HANDOFF.STORAGE_KEY, value);
    else window.sessionStorage.removeItem(ZOOM_HANDOFF.STORAGE_KEY);
  } catch {
    // Private browsing or quota errors must not break the in-memory handoff.
  }
}

/**
 * Read the handed-off transcript once, persist it in sessionStorage across reloads until import
 * finishes, and clear it from the address bar so a 100 KB URL stays out of history and bookmarks.
 *
 * @returns Whether a handoff fragment is active, the decode query, and a clear callback.
 */
export function useZoomHandoff() {
  const location = useLocation();
  const navigate = useNavigate();
  const [fragment] = useState(() => {
    if (location.hash) {
      writeStoredFragment(location.hash);
      return location.hash;
    }
    return readStoredFragment();
  });
  const hasFragment = fragment !== "";
  const clear = useCallback(() => writeStoredFragment(""), []);

  useEffect(() => {
    if (location.hash) navigate({ hash: "" }, { replace: true });
  }, [location.hash, navigate]);

  const query = useQuery({
    queryKey: queryKeys.zoomHandoff.fragment(fragment),
    queryFn: () => decodeHandoff(fragment),
    enabled: hasFragment,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  // Drop invalid fragments from sessionStorage so revisiting /import/zoom shows the install guide.
  useEffect(() => {
    if (query.isSuccess && query.data === null) clear();
  }, [query.isSuccess, query.data, clear]);

  return { hasFragment, query, clear };
}
