"use client";

import { useCallback, useEffect, useRef } from "react";
import type { CaptureAxonometricPreview } from "@/features/studio/Viewport/ThreeModelCanvas";

export const MAX_AXONOMETRIC_PREVIEW_BYTES = 250 * 1024;

type CaptureReadyWaiter = (capture: CaptureAxonometricPreview | undefined) => void;

export function useAxonometricPreviewCapture() {
  const captureRef = useRef<CaptureAxonometricPreview | undefined>(undefined);
  const waitersRef = useRef<CaptureReadyWaiter[]>([]);

  const handleCaptureReady = useCallback((capture: CaptureAxonometricPreview | undefined) => {
    captureRef.current = capture;
    if (!capture) return;
    const waiters = waitersRef.current;
    waitersRef.current = [];
    waiters.forEach((resolve) => resolve(capture));
  }, []);

  const waitForCaptureReady = useCallback((timeoutMs = 5000) => new Promise<CaptureAxonometricPreview | undefined>((resolve) => {
    if (captureRef.current) {
      resolve(captureRef.current);
      return;
    }

    let settled = false;
    const resolveOnce: CaptureReadyWaiter = (capture) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(capture);
    };
    const timeoutId = window.setTimeout(() => {
      waitersRef.current = waitersRef.current.filter((waiter) => waiter !== resolveOnce);
      resolveOnce(undefined);
    }, timeoutMs);
    waitersRef.current.push(resolveOnce);
  }), []);

  const capturePreview = useCallback(async () => {
    const capture = captureRef.current ?? await waitForCaptureReady();
    if (!capture) throw new Error("preview_not_ready");
    const dataUrl = await capture();
    if (new TextEncoder().encode(dataUrl).byteLength > MAX_AXONOMETRIC_PREVIEW_BYTES) {
      throw new Error("preview_too_large");
    }
    return dataUrl;
  }, [waitForCaptureReady]);

  useEffect(() => () => {
    const waiters = waitersRef.current;
    waitersRef.current = [];
    waiters.forEach((resolve) => resolve(undefined));
  }, []);

  return { handleCaptureReady, capturePreview };
}
