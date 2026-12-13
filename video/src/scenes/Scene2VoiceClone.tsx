import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { AlertTriangle, AudioWaveform, Copy, Radio } from "lucide-react";
import {
  CanvasBackdrop,
  MonoPill,
  WaveformBars,
} from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

export const Scene2VoiceClone: React.FC = () => {
  const frame = useCurrentFrame();

  const headerEnter = enterSlideUp(frame, 2, 18, MOTION.standard);
  const topCardEnter = enterSlideUp(frame, 10, 20, MOTION.standard);

  // Sample capture bracket sweeps from 0.15 -> 0.52 of the real waveform
  const captureProg = enterProgress(frame, 22, 24);
  const captureEnd = interpolate(captureProg, [0, 1], [0.18, 0.56]);
  const capturedSec = interpolate(captureProg, [0, 1], [0.0, 3.0]);

  // Clone synthesis transfer & mirror panel emergence
  const cloneTransfer = enterProgress(frame, 52, 18);
  const cloneCardEnter = enterSlideUp(frame, 62, 24, MOTION.hero);
  const matchPercent = interpolate(
    enterProgress(frame, 66, 26),
    [0, 1],
    [41.2, 99.4],
  );
  const spoofBannerEnter = enterSlideUp(frame, 104, 14, MOTION.standard);

  return (
    <CanvasBackdrop
      accent="danger"
      accentOpacity={interpolate(cloneTransfer, [0, 1], [0.08, 0.28])}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: "56px 120px",
          gap: 36,
        }}
      >
        {/* Top Editorial Header */}
        <div
          style={{
            ...headerEnter,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 16,
            textAlign: "center",
          }}
        >
          <MonoPill variant="danger" dot>
            <AudioWaveform size={16} />
            Real-Time Voice Cloning
          </MonoPill>
          <h2
            style={{
              margin: 0,
              fontSize: 64,
              fontWeight: 700,
              letterSpacing: "-0.035em",
              lineHeight: 1.08,
              color: COLORS.white,
            }}
          >
            3 seconds of audio.{" "}
            <span style={{ color: COLORS.dangerBright }}>
              Cloned in real time.
            </span>
          </h2>
        </div>

        {/* Hero Stage: Real vs Cloned Identical Waveforms */}
        <div
          style={{
            width: "100%",
            maxWidth: 1360,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 0,
          }}
        >
          {/* Card 1: Real Voice Sample */}
          <div
            style={{
              ...topCardEnter,
              width: "100%",
              borderRadius: 28,
              backgroundColor: COLORS.surface,
              border: `1.5px solid ${COLORS.borderStrong}`,
              padding: "30px 42px",
              display: "flex",
              flexDirection: "column",
              gap: 20,
              position: "relative",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                }}
              >
                <div
                  style={{
                    width: 11,
                    height: 11,
                    borderRadius: "50%",
                    backgroundColor: COLORS.white,
                  }}
                />
                <span
                  style={{
                    fontSize: 22,
                    fontWeight: 600,
                    color: COLORS.white,
                  }}
                >
                  Original Voice
                </span>
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 16,
                    color: COLORS.textMuted,
                  }}
                >
                  Voicemail · Instagram Reel · Podcast clip
                </span>
              </div>

              <div
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 17,
                  padding: "7px 16px",
                  borderRadius: 999,
                  backgroundColor:
                    captureProg > 0.1 ? COLORS.dangerBg : "rgba(255,255,255,0.05)",
                  border: `1px solid ${
                    captureProg > 0.1 ? COLORS.dangerBorder : COLORS.border
                  }`,
                  color:
                    captureProg > 0.1 ? COLORS.dangerBright : COLORS.textSecondary,
                }}
              >
                SAMPLE: {capturedSec.toFixed(1)}s CAPTURED
              </div>
            </div>

            {/* Waveform with razor-sharp capture window overlay */}
            <div
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "16px 0",
              }}
            >
              <WaveformBars
                frame={frame}
                barCount={76}
                width={1260}
                maxHeight={106}
                color="rgba(255,255,255,0.88)"
                seedOffset={2.1}
                highlightRange={captureProg > 0.02 ? [0.18, captureEnd] : null}
                highlightColor={COLORS.dangerBright}
              />

              {/* Capture bracket box */}
              {captureProg > 0.02 && (
                <div
                  style={{
                    position: "absolute",
                    left: `${18}%`,
                    width: `${(captureEnd - 0.18) * 100}%`,
                    top: 2,
                    bottom: 2,
                    border: `2px solid ${COLORS.danger}`,
                    backgroundColor: "rgba(244, 63, 94, 0.10)",
                    borderRadius: 12,
                    pointerEvents: "none",
                  }}
                />
              )}
            </div>
          </div>

          {/* Signal Cloning Connector */}
          <div
            style={{
              height: 76,
              width: "100%",
              position: "relative",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: cloneTransfer,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: 0,
                transform: "translateX(-1px)",
                width: 2,
                height: interpolate(cloneTransfer, [0, 1], [0, 76]),
                background: `linear-gradient(180deg, ${COLORS.white} 0%, ${COLORS.danger} 100%)`,
              }}
            />
            <div
              style={{
                position: "relative",
                zIndex: 1,
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 18px",
                borderRadius: 999,
                backgroundColor: COLORS.surfaceRecessed,
                border: `1px solid ${COLORS.dangerBorder}`,
                fontFamily: MONO_FONT,
                fontSize: 16,
                color: COLORS.dangerBright,
              }}
            >
              <Copy size={15} />
              <span>CLONING VOICEPRINT → LIVE PHONE OUTPUT</span>
            </div>
          </div>

          {/* Card 2: Cloned Synthetic Voice (identical waveform!) */}
          <div
            style={{
              ...cloneCardEnter,
              width: "100%",
              borderRadius: 28,
              background:
                "linear-gradient(180deg, rgba(244,63,94,0.09) 0%, #111111 100%)",
              border: `1.5px solid ${COLORS.dangerBorder}`,
              padding: "30px 42px",
              display: "flex",
              flexDirection: "column",
              gap: 20,
              boxShadow: "0 24px 70px rgba(244, 63, 94, 0.12)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <Radio size={20} color={COLORS.dangerBright} />
                <span
                  style={{
                    fontSize: 22,
                    fontWeight: 600,
                    color: COLORS.dangerBright,
                  }}
                >
                  AI Voice Clone
                </span>
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 16,
                    color: COLORS.textSecondary,
                  }}
                >
                  140ms latency · Speaks anything the scammer types or says
                </span>
              </div>

              <div
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 18,
                  fontWeight: 600,
                  color: COLORS.dangerBright,
                }}
              >
                {matchPercent.toFixed(1)}% MATCH
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "16px 0",
              }}
            >
              {/* Exact same seedOffset as top card: visually identical waveform! */}
              <WaveformBars
                frame={frame}
                barCount={76}
                width={1260}
                maxHeight={106}
                color={COLORS.danger}
                seedOffset={2.1}
              />
            </div>
          </div>
        </div>

        {/* Bottom Spoof Warning Footer */}
        <div
          style={{
            ...spoofBannerEnter,
            display: "inline-flex",
            alignItems: "center",
            gap: 14,
            padding: "14px 28px",
            borderRadius: 999,
            backgroundColor: COLORS.surface,
            border: `1px solid ${COLORS.dangerBorder}`,
            fontFamily: MONO_FONT,
            fontSize: 19,
            color: COLORS.textPrimary,
          }}
        >
          <AlertTriangle size={20} color={COLORS.dangerBright} />
          <span>Caller ID can be spoofed in seconds. A voice alone proves nothing.</span>
        </div>
      </div>
    </CanvasBackdrop>
  );
};
