"use client";

import { useState, useEffect, useCallback } from "react";
import { logger } from "./logger";

async function requestCsrfToken(): Promise<string | null> {
  try {
    const res = await fetch("/api/csrf");
    if (res.ok) {
      const data = await res.json();
      return typeof data.csrfToken === "string" ? data.csrfToken : null;
    }
  } catch (err) {
    logger.warn({ err }, "CSRF token fetch failed");
  }
  return null;
}

/**
 * Hook that fetches a CSRF token from /api/csrf on mount
 * and provides it for inclusion in fetch headers.
 */
export function useCSRF() {
  const [csrfToken, setCsrfToken] = useState<string | null>(null);

  const refreshToken = useCallback(async () => {
    const token = await requestCsrfToken();
    if (token !== null) {
      setCsrfToken(token);
    }
  }, []);

  useEffect(() => {
    let active = true;
    requestCsrfToken().then((token) => {
      if (active && token !== null) {
        setCsrfToken(token);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return { csrfToken, refreshToken };
}
