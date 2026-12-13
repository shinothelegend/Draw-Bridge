"use client";

import { useCallback, useEffect, useState } from "react";

/** Keeps server data current. Starts from the server-rendered value, so nothing flashes. */
export function usePoll<T>(url: string, initial: T, everyMs = 15_000) {
  const [data, setData] = useState<T>(initial);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as T);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [url]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, everyMs);
    return () => clearInterval(id);
  }, [refresh, everyMs]);

  return { data, failed, refresh };
}
