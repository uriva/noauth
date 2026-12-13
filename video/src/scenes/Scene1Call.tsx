import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { MicOff, Phone, PhoneOff, Volume2, ShieldAlert } from "lucide-react";
import {
  CanvasBackdrop,
  MonoPill,
  WaveformBars,
} from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

export const Scene1Call: React.FC = () => {
  const frame = useCurrentFrame();

  const phoneEnter = enterSlideUp(frame, 4, 28, MOTION.hero);
  const badgeEnter = enterSlideUp(frame, 12, 16, MOTION.standard);
  const titleEnter = enterSlideUp(frame, 18, 22, MOTION.hero);
  const pill1Enter = enterSlideUp(frame, 52, 16, MOTION.standard);
  const pill2Enter = enterSlideUp(frame, 88, 16, MOTION.standard);

  // Subtle ticking call timer: 00:03 -> 00:10
  const elapsedSec = 3 + Math.floor(frame / 30);
  const timerStr = `00:${String(elapsedSec).padStart(2, "0")}`;

  // Subtle audio-reactive ring halo around avatar
  const pulse = 0.5 + 0.5 * Math.sin(frame * 0.18);
  const ringScale = interpolate(pulse, [0, 1], [1.0, 1.14]);
  const ringOpacity = interpolate(pulse, [0, 1], [0.35, 0.08]);

  return (
    <CanvasBackdrop accent="neutral" accentOpacity={0.28}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: "0 120px",
          gap: 110,
        }}
      >
        {/* Hero Left: Realistic Dark Smartphone Call UI */}
        <div
          style={{
            ...phoneEnter,
            width: 450,
            height: 760,
            borderRadius: 56,
            background: "linear-gradient(180deg, #151515 0%, #0D0D0D 100%)",
            border: `2px solid ${COLORS.borderStrong}`,
            boxShadow:
              "0 40px 100px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.08)",
            padding: "28px 34px 40px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
            position: "relative",
            flexShrink: 0,
          }}
        >
          {/* Dynamic Island */}
          <div
            style={{
              width: 124,
              height: 32,
              borderRadius: 999,
              backgroundColor: "#000000",
              border: "1px solid #1E1E1E",
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              paddingRight: 12,
            }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                backgroundColor: COLORS.emerald,
                boxShadow: `0 0 8px ${COLORS.emerald}`,
              }}
            />
          </div>

          {/* Caller Info */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              marginTop: 14,
              gap: 10,
            }}
          >
            <div
              style={{
                fontFamily: MONO_FONT,
                fontSize: 16,
                letterSpacing: "0.08em",
                color: COLORS.emeraldBright,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span>HD VOICE</span>
              <span style={{ opacity: 0.4 }}>·</span>
              <span>{timerStr}</span>
            </div>

            {/* Avatar with subtle active speaking halo */}
            <div
              style={{
                position: "relative",
                width: 132,
                height: 132,
                marginTop: 14,
                marginBottom: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: -8,
                  borderRadius: "50%",
                  border: `2px solid rgba(255,255,255,${ringOpacity})`,
                  transform: `scale(${ringScale})`,
                }}
              />
              <div
                style={{
                  width: 128,
                  height: 128,
                  borderRadius: "50%",
                  background:
                    "linear-gradient(145deg, #27272A 0%, #141416 100%)",
                  border: `1.5px solid ${COLORS.borderStrong}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 42,
                  fontWeight: 600,
                  letterSpacing: "-0.03em",
                  color: COLORS.white,
                }}
              >
                AC
              </div>
            </div>

            <div
              style={{
                fontSize: 38,
                fontWeight: 600,
                letterSpacing: "-0.025em",
                color: COLORS.white,
              }}
            >
              Alex Chen
            </div>
            <div
              style={{
                fontFamily: MONO_FONT,
                fontSize: 17,
                color: COLORS.textSecondary,
              }}
            >
              Mobile · +1 (415) 555-0194
            </div>
          </div>

          {/* Live Familiar Voice Waveform */}
          <div
            style={{
              width: "100%",
              padding: "22px 18px",
              borderRadius: 24,
              backgroundColor: "rgba(255,255,255,0.03)",
              border: `1px solid ${COLORS.border}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 10,
            }}
          >
            <WaveformBars
              frame={frame}
              barCount={30}
              width={330}
              maxHeight={62}
              color={COLORS.white}
              intensity={0.95}
            />
            <div
              style={{
                fontFamily: MONO_FONT,
                fontSize: 13,
                letterSpacing: "0.08em",
                color: COLORS.textMuted,
              }}
            >
              INCOMING AUDIO STREAM
            </div>
          </div>

          {/* Static Call Controls (restraint: don't animate decorative buttons) */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
              padding: "0 16px",
            }}
          >
            {[
              { icon: MicOff, label: "Mute", bg: "#1E1E1E" },
              { icon: Volume2, label: "Speaker", bg: "#2B2B2B" },
              { icon: PhoneOff, label: "End", bg: "#DC2626" },
            ].map((btn) => {
              const Icon = btn.icon;
              return (
                <div
                  key={btn.label}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      width: 68,
                      height: 68,
                      borderRadius: "50%",
                      backgroundColor: btn.bg,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon size={28} color="#FFFFFF" strokeWidth={2} />
                  </div>
                  <span
                    style={{
                      fontSize: 14,
                      color: COLORS.textMuted,
                    }}
                  >
                    {btn.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Editorial Copy */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 30,
            maxWidth: 780,
          }}
        >
          <div style={badgeEnter}>
            <MonoPill variant="neutral" dot>
              <Phone size={16} />
              Incoming Call
            </MonoPill>
          </div>

          <h1
            style={{
              ...titleEnter,
              margin: 0,
              fontSize: 74,
              lineHeight: 1.06,
              fontWeight: 700,
              letterSpacing: "-0.035em",
              color: COLORS.white,
            }}
          >
            It sounds just like
            <br />
            someone you trust.
          </h1>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 16,
              marginTop: 8,
            }}
          >
            <div
              style={{
                ...pill1Enter,
                display: "flex",
                alignItems: "center",
                gap: 16,
                padding: "18px 26px",
                borderRadius: 20,
                background: COLORS.surface,
                border: `1px solid ${COLORS.border}`,
                width: "fit-content",
              }}
            >
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  backgroundColor: COLORS.white,
                }}
              />
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 500,
                  color: COLORS.textPrimary,
                }}
              >
                Same voice, cadence, and tone
              </span>
            </div>

            <div
              style={{
                ...pill2Enter,
                display: "flex",
                alignItems: "center",
                gap: 16,
                padding: "18px 26px",
                borderRadius: 20,
                background: COLORS.surface,
                border: `1px solid ${COLORS.border}`,
                width: "fit-content",
              }}
            >
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  backgroundColor: COLORS.white,
                }}
              />
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 500,
                  color: COLORS.textPrimary,
                }}
              >
                Same caller ID on your screen
              </span>
            </div>
          </div>

          {/* Subtle foreshadowing micro-caption right before cut */}
          <div
            style={{
              opacity: enterProgress(frame, 138, MOTION.standard),
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              fontFamily: MONO_FONT,
              fontSize: 18,
              color: COLORS.dangerBright,
              marginTop: 6,
            }}
          >
            <ShieldAlert size={18} />
            <span>Except it isn&apos;t them.</span>
          </div>
        </div>
      </div>
    </CanvasBackdrop>
  );
};
