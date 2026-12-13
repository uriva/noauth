import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { COLORS, MONO_FONT, SANS_FONT } from "../theme";

export const NoAuthKeyIcon: React.FC<{
  size?: number;
  color?: string;
  bg?: string;
  borderColor?: string;
}> = ({
  size = 44,
  color = COLORS.white,
  bg = "#141414",
  borderColor = COLORS.borderStrong,
}) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.26),
      background: bg,
      border: `1.5px solid ${borderColor}`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    }}
  >
    <svg
      width={size * 0.72}
      height={size * 0.72}
      viewBox="0 0 64 64"
      fill="none"
    >
      <circle cx="24" cy="32" r="9.5" stroke={color} strokeWidth="4.4" />
      <path
        d="M33.5 32H49.5"
        stroke={color}
        strokeWidth="4.4"
        strokeLinecap="round"
      />
      <path
        d="M43 32V39.5"
        stroke={color}
        strokeWidth="4.4"
        strokeLinecap="round"
      />
      <path
        d="M49.5 32V37.5"
        stroke={color}
        strokeWidth="4.4"
        strokeLinecap="round"
      />
    </svg>
  </div>
);

export const CanvasBackdrop: React.FC<{
  accent?: "neutral" | "danger" | "emerald";
  accentOpacity?: number;
  showGrid?: boolean;
  children: React.ReactNode;
}> = ({
  accent = "neutral",
  accentOpacity = 0.22,
  showGrid = true,
  children,
}) => {
  const frame = useCurrentFrame();
  // Subliminal texture drift only (Tier 3 ambient)
  const driftX = Math.sin(frame * 0.012) * 14;
  const driftY = Math.cos(frame * 0.01) * 10;

  const glowColor =
    accent === "danger"
      ? `rgba(244, 63, 94, ${accentOpacity})`
      : accent === "emerald"
        ? `rgba(16, 185, 129, ${accentOpacity})`
        : `rgba(255, 255, 255, ${accentOpacity * 0.25})`;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bg,
        fontFamily: SANS_FONT,
        color: COLORS.textPrimary,
        overflow: "hidden",
      }}
    >
      {/* Subtle architectural dot grid matching noauth og-image */}
      {showGrid && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "radial-gradient(rgba(255,255,255,0.065) 1.2px, transparent 1.2px)",
            backgroundSize: "34px 34px",
            opacity: 0.9,
          }}
        />
      )}

      {/* Soft ambient radial illumination */}
      <div
        style={{
          position: "absolute",
          inset: -120,
          background: `radial-gradient(ellipse 68% 58% at ${50 + driftX * 0.12}% ${44 + driftY * 0.12}%, ${glowColor} 0%, rgba(10,10,10,0) 70%)`,
          pointerEvents: "none",
        }}
      />

      {/* Subtle vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 50% 50%, transparent 56%, rgba(0,0,0,0.68) 100%)",
          pointerEvents: "none",
        }}
      />

      <AbsoluteFill>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

export const MonoPill: React.FC<{
  children: React.ReactNode;
  variant?: "neutral" | "danger" | "emerald";
  dot?: boolean;
  style?: React.CSSProperties;
}> = ({ children, variant = "neutral", dot = false, style }) => {
  const palette =
    variant === "danger"
      ? {
          bg: COLORS.dangerBg,
          border: COLORS.dangerBorder,
          text: COLORS.dangerBright,
          dot: COLORS.danger,
        }
      : variant === "emerald"
        ? {
            bg: COLORS.emeraldBg,
            border: COLORS.emeraldBorder,
            text: COLORS.emeraldBright,
            dot: COLORS.emerald,
          }
        : {
            bg: "rgba(255,255,255,0.04)",
            border: COLORS.borderStrong,
            text: COLORS.textSecondary,
            dot: COLORS.textSecondary,
          };

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 20px",
        borderRadius: 999,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        fontFamily: MONO_FONT,
        fontSize: 18,
        fontWeight: 500,
        letterSpacing: "0.06em",
        color: palette.text,
        textTransform: "uppercase",
        ...style,
      }}
    >
      {dot && (
        <span
          style={{
            width: 9,
            height: 9,
            borderRadius: "50%",
            backgroundColor: palette.dot,
            boxShadow: `0 0 12px ${palette.dot}`,
          }}
        />
      )}
      {children}
    </div>
  );
};

export const WaveformBars: React.FC<{
  frame: number;
  barCount?: number;
  width?: number;
  maxHeight?: number;
  color: string;
  seedOffset?: number;
  intensity?: number;
  highlightRange?: [number, number] | null;
  highlightColor?: string;
}> = ({
  frame,
  barCount = 44,
  width = 560,
  maxHeight = 84,
  color,
  seedOffset = 0,
  intensity = 1,
  highlightRange = null,
  highlightColor = COLORS.danger,
}) => {
  const barWidth = Math.max(4, Math.floor((width - (barCount - 1) * 5) / barCount));

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 5,
        height: maxHeight,
        width,
      }}
    >
      {Array.from({ length: barCount }).map((_, idx) => {
        const norm = idx / (barCount - 1);
        const envelope = Math.sin(norm * Math.PI);
        const wave1 = Math.sin(frame * 0.24 + idx * 0.48 + seedOffset);
        const wave2 = Math.cos(frame * 0.16 - idx * 0.85 + seedOffset * 1.7);
        const wave3 = Math.sin(frame * 0.37 + idx * 1.35);
        const combined = Math.abs(wave1 * 0.5 + wave2 * 0.32 + wave3 * 0.18);
        const h = Math.max(
          8,
          (12 + combined * (maxHeight - 14) * (0.35 + 0.65 * envelope)) *
            intensity,
        );

        const isHighlighted =
          highlightRange &&
          norm >= highlightRange[0] &&
          norm <= highlightRange[1];

        return (
          <div
            key={idx}
            style={{
              width: barWidth,
              height: h,
              borderRadius: 999,
              backgroundColor: isHighlighted ? highlightColor : color,
              opacity: isHighlighted ? 1 : 0.85,
            }}
          />
        );
      })}
    </div>
  );
};
