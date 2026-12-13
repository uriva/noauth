import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { EyeOff, ScanFace, Video } from "lucide-react";
import { CanvasBackdrop, MonoPill } from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

// Crisp geometric facial landmark mesh mapped precisely to the centered portrait
const FACE_MESH_LINES: Array<[number, number, number, number]> = [
  // Outer jawline & temples
  [395, 220, 420, 150],
  [420, 150, 500, 128],
  [500, 128, 580, 150],
  [580, 150, 605, 220],
  [395, 220, 405, 315],
  [405, 315, 448, 392],
  [448, 392, 500, 424],
  [500, 424, 552, 392],
  [552, 392, 595, 315],
  [595, 315, 605, 220],
  // Brows
  [424, 212, 464, 200],
  [464, 200, 492, 214],
  [508, 214, 536, 200],
  [536, 200, 576, 212],
  // Eyes
  [432, 240, 458, 228],
  [458, 228, 484, 240],
  [484, 240, 458, 250],
  [458, 250, 432, 240],
  [516, 240, 542, 228],
  [542, 228, 568, 240],
  [568, 240, 542, 250],
  [542, 250, 516, 240],
  // Nose bridge & nostrils
  [500, 198, 500, 294],
  [492, 214, 480, 292],
  [508, 214, 520, 292],
  [480, 292, 500, 306],
  [520, 292, 500, 306],
  // Cheekbone triangulation
  [395, 220, 432, 240],
  [405, 315, 432, 240],
  [405, 315, 480, 292],
  [448, 392, 462, 344],
  [605, 220, 568, 240],
  [595, 315, 568, 240],
  [595, 315, 520, 292],
  [552, 392, 538, 344],
  // Mouth & chin
  [462, 344, 500, 336],
  [500, 336, 538, 344],
  [462, 344, 500, 362],
  [538, 344, 500, 362],
  [462, 344, 500, 424],
  [538, 344, 500, 424],
  [500, 306, 500, 336],
  [500, 362, 500, 424],
];

const FACE_NODES: Array<[number, number]> = [
  [395, 220],
  [420, 150],
  [500, 128],
  [580, 150],
  [605, 220],
  [405, 315],
  [448, 392],
  [500, 424],
  [552, 392],
  [595, 315],
  [458, 239],
  [542, 239],
  [500, 294],
  [480, 292],
  [520, 292],
  [462, 344],
  [538, 344],
  [500, 348],
];

export const Scene3Deepfake: React.FC = () => {
  const frame = useCurrentFrame();

  const windowEnter = enterSlideUp(frame, 4, 24, MOTION.hero);
  const topBadgeEnter = enterSlideUp(frame, 8, 14, MOTION.standard);

  // Subtle living webcam zoom so the video call feels genuinely alive
  const camScale = interpolate(frame, [0, 270], [1.02, 1.07], {
    extrapolateRight: "clamp",
  });

  // The ONE "wow" moment: laser scan sweeps in, locks facial mesh, then peels back to reveal the imposter!
  const meshReveal = enterProgress(frame, 36, 24);
  const peelSweep = enterProgress(frame, 68, 42);
  // Peel reveals imposter on the LEFT side from 0% -> 50% (clean center split right down the face!)
  const splitPercent = interpolate(peelSweep, [0, 1], [0, 50]);

  const statementEnter = enterSlideUp(frame, 136, 20, MOTION.hero);

  return (
    <CanvasBackdrop accent="danger" accentOpacity={0.24}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
          height: "100%",
          padding: "46px 100px 54px",
        }}
      >
        {/* Top Row: Pill + Status */}
        <div
          style={{
            ...topBadgeEnter,
            width: "100%",
            maxWidth: 1260,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <MonoPill variant="danger" dot>
            <Video size={16} />
            Live Video Deepfake
          </MonoPill>

          <div
            style={{
              fontFamily: MONO_FONT,
              fontSize: 17,
              color:
                meshReveal > 0.2 ? COLORS.dangerBright : COLORS.textSecondary,
              display: "flex",
              alignItems: "center",
              gap: 10,
            }}
          >
            <ScanFace size={18} />
            <span>
              {peelSweep > 0.2
                ? "REAL-TIME FACE SWAP ACTIVE · 60 FPS"
                : "LIVE VIDEO CALL · 1080P"}
            </span>
          </div>
        </div>

        {/* Hero Video Call Frame */}
        <div
          style={{
            ...windowEnter,
            width: 1260,
            height: 708,
            borderRadius: 30,
            overflow: "hidden",
            border: `2px solid ${
              meshReveal > 0.2 ? COLORS.dangerBorder : COLORS.borderStrong
            }`,
            backgroundColor: "#050505",
            boxShadow:
              "0 36px 100px rgba(0,0,0,0.85), 0 0 80px rgba(244,63,94,0.12)",
            position: "relative",
          }}
        >
          {/* Layer 1: Realistic friendly video-call person (Full frame) */}
          <Img
            src={staticFile("videocall-person.jpg")}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${camScale})`,
            }}
          />

          {/* Layer 2: Hooded imposter revealed on the LEFT side of the peel line */}
          {splitPercent > 0.5 && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
              }}
            >
              <Img
                src={staticFile("imposter-cam.jpg")}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: `scale(${camScale})`,
                  filter: "contrast(1.08) saturate(0.85)",
                }}
              />
              {/* Subtle crimson tint over raw imposter camera */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background:
                    "linear-gradient(90deg, rgba(244,63,94,0.12) 0%, rgba(244,63,94,0.22) 100%)",
                }}
              />
            </div>
          )}

          {/* Layer 3: Precision AI Facial Landmark Wireframe Mesh */}
          <svg
            viewBox="0 0 1000 562"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              opacity: meshReveal * 0.92,
              pointerEvents: "none",
            }}
          >
            <g transform="translate(0, -14) translate(500, 240) scale(0.95, 0.87) translate(-500, -240)">
              {/* Bounding tracking reticle around face */}
              <g stroke={COLORS.dangerBright} strokeWidth="2.2" fill="none">
                <path d="M 362 135 L 362 104 L 393 104" />
                <path d="M 638 135 L 638 104 L 607 104" />
                <path d="M 362 415 L 362 446 L 393 446" />
                <path d="M 638 415 L 638 446 L 607 446" />
              </g>

              {/* Mesh triangles */}
              {FACE_MESH_LINES.map(([x1, y1, x2, y2], idx) => (
                <line
                  key={idx}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={COLORS.dangerBright}
                  strokeWidth="1.25"
                  strokeOpacity={0.72}
                />
              ))}

              {/* Landmark tracking nodes */}
              {FACE_NODES.map(([cx, cy], idx) => (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r="3.2"
                  fill="#FFFFFF"
                  stroke={COLORS.danger}
                  strokeWidth="1.5"
                />
              ))}
            </g>
          </svg>

          {/* Vertical Razor Scanline Divider */}
          {splitPercent > 0.5 && (
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${splitPercent}%`,
                width: 3,
                backgroundColor: COLORS.dangerBright,
                boxShadow: `0 0 24px ${COLORS.danger}, 0 0 8px #FFFFFF`,
                transform: "translateX(-1.5px)",
              }}
            />
          )}

          {/* Top-Left & Top-Right Inside-Frame Telemetry Tags */}
          {splitPercent > 18 && (
            <div
              style={{
                position: "absolute",
                top: 24,
                left: 26,
                padding: "9px 18px",
                borderRadius: 12,
                backgroundColor: "rgba(10, 10, 10, 0.82)",
                border: `1px solid ${COLORS.dangerBorder}`,
                fontFamily: MONO_FONT,
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: "0.06em",
                color: COLORS.dangerBright,
              }}
            >
              ACTUAL CALLER · UNKNOWN OPERATOR
            </div>
          )}

          <div
            style={{
              position: "absolute",
              top: 24,
              right: 26,
              padding: "9px 18px",
              borderRadius: 12,
              backgroundColor: "rgba(10, 10, 10, 0.82)",
              border: `1px solid ${
                peelSweep > 0.2 ? COLORS.dangerBorder : "rgba(255,255,255,0.16)"
              }`,
              fontFamily: MONO_FONT,
              fontSize: 15,
              fontWeight: 600,
              letterSpacing: "0.06em",
              color: peelSweep > 0.2 ? COLORS.white : COLORS.textPrimary,
            }}
          >
            {peelSweep > 0.2
              ? "SYNTHETIC FACE OVERLAY · ALEX CHEN"
              : "● ALEX CHEN · VIDEO CALL"}
          </div>

          {/* Bottom Video Call Chrome Bar */}
          <div
            style={{
              position: "absolute",
              left: 24,
              right: 24,
              bottom: 20,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "12px 22px",
              borderRadius: 16,
              backgroundColor: "rgba(10,10,10,0.78)",
              border: "1px solid rgba(255,255,255,0.10)",
            }}
          >
            <span
              style={{
                fontFamily: MONO_FONT,
                fontSize: 15,
                color: COLORS.textSecondary,
              }}
            >
              POSE LOCK: 99.6% · LIP SYNC: LIVE
            </span>
            <span
              style={{
                fontFamily: MONO_FONT,
                fontSize: 15,
                color: COLORS.dangerBright,
              }}
            >
              UNVERIFIED IDENTITY
            </span>
          </div>
        </div>

        {/* Bottom Punchline Statement */}
        <div
          style={{
            ...statementEnter,
            display: "flex",
            alignItems: "center",
            gap: 18,
          }}
        >
          <EyeOff size={34} color={COLORS.dangerBright} strokeWidth={2.2} />
          <div
            style={{
              fontSize: 48,
              fontWeight: 700,
              letterSpacing: "-0.03em",
              color: COLORS.white,
            }}
          >
            Seeing and hearing{" "}
            <span style={{ color: COLORS.dangerBright }}>
              isn&apos;t proof anymore.
            </span>
          </div>
        </div>
      </div>
    </CanvasBackdrop>
  );
};
