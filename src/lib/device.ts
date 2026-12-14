export type DeviceKind = "ios" | "android" | "desktop";

export const detectDeviceKind = (): DeviceKind => {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    return "ios";
  }
  if (/Android/i.test(ua)) return "android";
  return "desktop";
};

export const isMobileDevice = (): boolean => detectDeviceKind() !== "desktop";
