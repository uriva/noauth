import React from "react";
import { ArrowUpRight } from "lucide-react";
import { interpolate, useCurrentFrame } from "remotion";
import { CanvasBackdrop, NoAuthKeyIcon } from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

export const Scene7Outro: React.FC = () => {
  const frame = useCurrentFrame();

  const brandEnter = enterSlideUp(frame, 6, 20, MOTION.hero);
  const headlineEnter = enterSlideUp(frame, 18, 22, MOTION.hero);
  const ctaProg = enterProgress(frame, 42, MOTION.hero);
  const ctaScale = interpolate(ctaProg, [0, 1], [0.96, 1]);
  const footerEnter = enterSlideUp(frame, 58, 12, MOTION.standard);

  return (
    <CanvasBackdrop accent="emerald" accentOpacity={0.22}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: "0 140px",
          gap: 36,
          textAlign: "center",
        }}
      >
        {/* Brand Lockup */}
        <div
          style={{
            ...brandEnter,
            display: "flex",
            alignItems: "center",
            gap: 20,
          }}
        >
          <NoAuthKeyIcon
            size={68}
            color={COLORS.white}
            bg="#141414"
            borderColor={COLORS.borderStrong}
          />
          <span
            style={{
              fontSize: 64,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              color: COLORS.white,
            }}
          >
            noauth
          </span>
        </div>

        {/* Settled Closing Line */}
        <h1
          style={{
            ...headlineEnter,
            margin: 0,
            fontSize: 70,
            fontWeight: 700,
            letterSpacing: "-0.038em",
            lineHeight: 1.08,
            color: COLORS.white,
            maxWidth: 1180,
          }}
        >
          Before you trust a voice or a face —{" "}
          <span style={{ color: COLORS.emeraldBright }}>verify it.</span>
        </h1>

        {/* High-Contrast Primary CTA Pill matching NoAuth button style */}
        <div
          style={{
            opacity: ctaProg,
            transform: `scale(${ctaScale})`,
            marginTop: 12,
            display: "inline-flex",
            alignItems: "center",
            gap: 14,
            padding: "22px 44px",
            borderRadius: 999,
            backgroundColor: COLORS.white,
            color: COLORS.bg,
            fontSize: 30,
            fontWeight: 700,
            letterSpacing: "-0.02em",
            boxShadow:
              "0 20px 60px rgba(16, 185, 129, 0.22), 0 0 0 1px rgba(255,255,255,0.12)",
          }}
        >
          <span>noauth.uriv.me</span>
          <ArrowUpRight size={30} strokeWidth={2.5} />
        </div>

        {/* Quiet Metadata Footer */}
        <div
          style={{
            ...footerEnter,
            marginTop: 18,
            fontFamily: MONO_FONT,
            fontSize: 18,
            letterSpacing: "0.12em",
            color: COLORS.textMuted,
          }}
        >
          FREE FOREVER · OPEN SOURCE (MIT) · POST-QUANTUM · ZERO PROFILE DATA
        </div>
      </div>
    </CanvasBackdrop>
  );
};
