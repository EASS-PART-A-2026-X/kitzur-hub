/**
 * The transcript the Zoom bookmarklet put in this page's URL fragment.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { queryKeys } from "../api/keys";
import { decodeHandoff } from "../lib/zoomHandoff";

/**
 * Read the handed-off transcript once, then clear it from the address bar.
 *
 * Developer note: the fragment is kept in state from the first render, so clearing the address
 * (to keep a 100 KB URL out of history and bookmarks) does not lose it. Decoding is async
 * (DecompressionStream), so it runs as a query and renders through QueryState.
 *
 * @returns Whether the page was opened with a fragment, and the decode query.
 */
export function useZoomHandoff() {
  const location = useLocation();
  const navigate = useNavigate();
  const [fragment] = useState(location.hash);
  const hasFragment = fragment !== "";

  useEffect(() => {
    if (hasFragment) navigate({ hash: "" }, { replace: true });
  }, [hasFragment, navigate]);

  const query = useQuery({
    queryKey: queryKeys.zoomHandoff.fragment(fragment),
    queryFn: () => decodeHandoff(fragment),
    enabled: hasFragment,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return { hasFragment, query };
}
