import { Easing, interpolate } from "remotion";
import { loadFont as loadDMSans } from "@remotion/google-fonts/DMSans";
import { loadFont as loadJetBrainsMono } from "@remotion/google-fonts/JetBrainsMono";

export const { fontFamily: SANS_FONT } = loadDMSans("normal", {
  weights: ["400", "500", "600", "700"],
  subsets: ["latin"],
});

export const { fontFamily: MONO_FONT } = loadJetBrainsMono("normal", {
  weights: ["400", "500", "600"],
  subsets: ["latin"],
});

export const COLORS = {
  bg: "#0A0A0A",
  surface: "#111111",
  surfaceElevated: "#161616",
  surfaceRecessed: "#0B0B0B",
  border: "#232323",
  borderStrong: "#353535",
  white: "#FFFFFF",
  textPrimary: "#F5F5F5",
  textSecondary: "#A3A3A3",
  textMuted: "#737373",
  textDim: "#525252",
  danger: "#F43F5E",
  dangerBright: "#FB7185",
  dangerBg: "rgba(244, 63, 94, 0.12)",
  dangerBorder: "rgba(244, 63, 94, 0.38)",
  emerald: "#10B981",
  emeraldBright: "#34D399",
  emeraldBg: "rgba(16, 185, 129, 0.12)",
  emeraldBorder: "rgba(16, 185, 129, 0.42)",
} as const;

// Motion-language spec: Calm-Sharp / Precision Security Tech
// Base timing unit = 12 frames (0.4s at 30fps)
export const MOTION = {
  micro: 6,
  standard: 12,
  hero: 24,
  stagger: 3,
  easeOut: Easing.bezier(0.22, 1, 0.36, 1),
  easeIn: Easing.bezier(0.4, 0, 1, 1),
  easeInOut: Easing.bezier(0.4, 0, 0.2, 1),
} as const;

export function enterProgress(
  frame: number,
  startFrame: number,
  duration: number = MOTION.standard,
): number {
  return interpolate(frame, [startFrame, startFrame + duration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: MOTION.easeOut,
  });
}

export function enterSlideUp(
  frame: number,
  startFrame: number,
  distance: number = 22,
  duration: number = MOTION.standard,
): { opacity: number; transform: string } {
  const p = enterProgress(frame, startFrame, duration);
  return {
    opacity: p,
    transform: `translateY(${(1 - p) * distance}px)`,
  };
}
