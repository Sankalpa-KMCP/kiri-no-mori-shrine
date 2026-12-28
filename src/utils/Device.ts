/**
 * Pure, testable desktop vs. mobile device classification.
 * Prevents standard 1280x720 desktop windows (where innerHeight === 720 < 768)
 * from being misclassified as mobile devices.
 */
export interface DeviceProbeInput {
  innerWidth: number;
  innerHeight: number;
  userAgent: string;
  hasCoarsePointer: boolean;
  maxTouchPoints: number;
}

export function detectIsMobileDevice(input: DeviceProbeInput): boolean {
  if (/iPhone|iPad|iPod|Android|Mobile/i.test(input.userAgent)) {
    return true;
  }
  const minDim = Math.min(input.innerWidth, input.innerHeight);
  // Require primary coarse pointer (prevents Windows touchscreen laptops with mouse/trackpad from being treated as phones)
  if (input.hasCoarsePointer && minDim < 900) {
    return true;
  }
  return false;
}

export function detectCurrentDeviceIsMobile(): boolean {
  const hasCoarse =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  return detectIsMobileDevice({
    innerWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
    innerHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    hasCoarsePointer: hasCoarse,
    maxTouchPoints: touchPoints,
  });
}
