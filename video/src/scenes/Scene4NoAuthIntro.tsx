import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { CanvasBackdrop, NoAuthKeyIcon } from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

export const Scene4NoAuthIntro: React.FC = () => {
  const frame = useCurrentFrame();

  // Surgical exhale: thin line opens -> NoAuth mark & wordmark land calmly
  const lineProg = enterProgress(frame, 4, 18);
  const logoProg = enterProgress(frame, 18, MOTION.hero);
  const logoScale = interpolate(logoProg, [0, 1], [0.94, 1.0]);
  const titleEnter = enterSlideUp(frame, 36, 22, MOTION.hero);
  const subEnter = enterSlideUp(frame, 52, 16, MOTION.standard);

  return (
    <CanvasBackdrop accent="emerald" accentOpacity={0.18}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          gap: 34,
          padding: "0 140px",
          textAlign: "center",
        }}
      >
        {/* Brand Lockup */}
        <div
          style={{
            opacity: logoProg,
            transform: `scale(${logoScale})`,
            display: "flex",
            alignItems: "center",
            gap: 26,
          }}
        >
          <NoAuthKeyIcon
            size={94}
            color={COLORS.white}
            bg="#121212"
            borderColor={COLORS.borderStrong}
          />
          <span
            style={{
              fontSize: 88,
              fontWeight: 700,
              letterSpacing: "-0.045em",
              color: COLORS.white,
            }}
          >
            noauth
          </span>
        </div>

        {/* Crisp horizontal divider line */}
        <div
          style={{
            width: interpolate(lineProg, [0, 1], [0, 160]),
            height: 2,
            background: `linear-gradient(90deg, transparent, ${COLORS.emeraldBright}, transparent)`,
            opacity: lineProg,
          }}
        />

        {/* Core Hero Message */}
        <h1
          style={{
            ...titleEnter,
            margin: 0,
            fontSize: 80,
            fontWeight: 700,
            letterSpacing: "-0.04em",
            lineHeight: 1.05,
            color: COLORS.white,
          }}
        >
          Prove it&apos;s really you.
        </h1>

        <div
          style={{
            ...subEnter,
            fontFamily: MONO_FONT,
            fontSize: 21,
            letterSpacing: "0.14em",
            color: COLORS.textSecondary,
            textTransform: "uppercase",
          }}
        >
          CRYPTOGRAPHIC PROOF · PHONE CALLS · VIDEO · CHAT
        </div>
      </div>
    </CanvasBackdrop>
  );
};
