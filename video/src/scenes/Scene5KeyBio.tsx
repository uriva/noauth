import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Globe,
  KeyRound,
  Lock,
  Smartphone,
} from "lucide-react";
import { CanvasBackdrop, MonoPill } from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

const PUBLIC_KEY_STR = "noauth:pq1:9kR4mX7vN2qP8wL3tY5cJ1hB";

export const Scene5KeyBio: React.FC = () => {
  const frame = useCurrentFrame();

  const headerEnter = enterSlideUp(frame, 2, 18, MOTION.standard);
  const pubCardEnter = enterSlideUp(frame, 14, 22, MOTION.hero);
  const privCardEnter = enterSlideUp(frame, 36, 22, MOTION.hero);
  const profileEnter = enterSlideUp(frame, 28, 24, MOTION.hero);

  // Beat 2: Public key glides/pastes into Instagram bio (synced to VO ~4.4s-8.0s)
  const transferProg = enterProgress(frame, 132, 26);
  const pasteProg = enterProgress(frame, 144, 72);
  const visibleChars = Math.round(pasteProg * PUBLIC_KEY_STR.length);
  const typedKey = PUBLIC_KEY_STR.slice(0, visibleChars);

  // Beat 3: Bio saved + emerald confirmation
  const savedProg = enterProgress(frame, 232, MOTION.hero);
  const isSaved = savedProg > 0.25;

  // Beat 4: Private key stays locked emphasis (synced to "only you hold the private pair")
  const privGlow = enterProgress(frame, 292, MOTION.hero);

  return (
    <CanvasBackdrop
      accent="emerald"
      accentOpacity={interpolate(savedProg, [0, 1], [0.12, 0.26])}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: "50px 96px",
          gap: 36,
        }}
      >
        {/* Top Header */}
        <div
          style={{
            ...headerEnter,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
            textAlign: "center",
          }}
        >
          <MonoPill variant="emerald" dot>
            <KeyRound size={16} />
            Step 1 · Public &amp; Private Key Pair
          </MonoPill>
          <h2
            style={{
              margin: 0,
              fontSize: 58,
              fontWeight: 700,
              letterSpacing: "-0.035em",
              lineHeight: 1.08,
              color: COLORS.white,
            }}
          >
            Put your public key in your bio.{" "}
            <span style={{ color: COLORS.emeraldBright }}>
              Keep the private one.
            </span>
          </h2>
        </div>

        {/* Main 2-Column Layout: Key Pair (Left) -> Social Bio (Right) */}
        <div
          style={{
            width: "100%",
            maxWidth: 1600,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 28,
          }}
        >
          {/* LEFT: Key Pair Cards */}
          <div
            style={{
              width: 630,
              display: "flex",
              flexDirection: "column",
              gap: 24,
              flexShrink: 0,
            }}
          >
            {/* Public Key Card */}
            <div
              style={{
                ...pubCardEnter,
                borderRadius: 26,
                backgroundColor: COLORS.surface,
                border: `1.5px solid ${
                  transferProg > 0.2 ? COLORS.white : COLORS.borderStrong
                }`,
                padding: "28px 32px",
                display: "flex",
                flexDirection: "column",
                gap: 16,
                boxShadow:
                  transferProg > 0.2
                    ? "0 20px 60px rgba(255,255,255,0.06)"
                    : "0 20px 50px rgba(0,0,0,0.5)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: "rgba(255,255,255,0.08)",
                      border: `1px solid ${COLORS.borderStrong}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Globe size={20} color={COLORS.white} />
                  </div>
                  <span
                    style={{
                      fontSize: 24,
                      fontWeight: 700,
                      color: COLORS.white,
                    }}
                  >
                    Public Key
                  </span>
                </div>

                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 13,
                    padding: "6px 14px",
                    borderRadius: 999,
                    backgroundColor: "rgba(255,255,255,0.06)",
                    border: `1px solid ${COLORS.borderStrong}`,
                    color: COLORS.textPrimary,
                  }}
                >
                  EVERYONE CAN READ
                </span>
              </div>

              <div
                style={{
                  padding: "14px 18px",
                  borderRadius: 14,
                  backgroundColor: COLORS.surfaceRecessed,
                  border: `1px solid ${COLORS.border}`,
                  fontFamily: MONO_FONT,
                  fontSize: 18,
                  color: COLORS.white,
                  letterSpacing: "-0.01em",
                }}
              >
                <span style={{ color: COLORS.textMuted }}>noauth:pq1:</span>
                9kR4mX7vN2qP8wL3…
              </div>

              <div
                style={{
                  fontSize: 18,
                  color: COLORS.textSecondary,
                  lineHeight: 1.45,
                }}
              >
                Paste it in your Instagram, X, Facebook, or LinkedIn bio — or a
                public post.
              </div>
            </div>

            {/* Private Key Card */}
            <div
              style={{
                ...privCardEnter,
                borderRadius: 26,
                background:
                  privGlow > 0.2
                    ? "linear-gradient(180deg, rgba(16,185,129,0.12) 0%, #111111 100%)"
                    : COLORS.surface,
                border: `1.5px solid ${
                  privGlow > 0.2 ? COLORS.emeraldBorder : COLORS.borderStrong
                }`,
                padding: "28px 32px",
                display: "flex",
                flexDirection: "column",
                gap: 16,
                boxShadow:
                  privGlow > 0.2
                    ? "0 20px 65px rgba(16,185,129,0.16)"
                    : "0 20px 50px rgba(0,0,0,0.5)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: COLORS.emeraldBg,
                      border: `1px solid ${COLORS.emeraldBorder}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Lock size={20} color={COLORS.emeraldBright} />
                  </div>
                  <span
                    style={{
                      fontSize: 24,
                      fontWeight: 700,
                      color: COLORS.white,
                    }}
                  >
                    Private Key
                  </span>
                </div>

                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 13,
                    padding: "6px 14px",
                    borderRadius: 999,
                    backgroundColor: COLORS.emeraldBg,
                    border: `1px solid ${COLORS.emeraldBorder}`,
                    color: COLORS.emeraldBright,
                  }}
                >
                  ONLY YOU HAVE IT
                </span>
              </div>

              <div
                style={{
                  padding: "14px 18px",
                  borderRadius: 14,
                  backgroundColor: COLORS.surfaceRecessed,
                  border: `1px solid ${COLORS.border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 18,
                    letterSpacing: "0.18em",
                    color: COLORS.emeraldBright,
                  }}
                >
                  ••••••••••••••••
                </span>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontFamily: MONO_FONT,
                    fontSize: 14,
                    color: COLORS.textSecondary,
                  }}
                >
                  <Smartphone size={15} color={COLORS.emeraldBright} />
                  <span>Your phone / Authenticator</span>
                </div>
              </div>

              <div
                style={{
                  fontSize: 18,
                  color: COLORS.textSecondary,
                  lineHeight: 1.45,
                }}
              >
                Stays locked on your device. Nobody else — not even an AI clone
                — has this key.
              </div>
            </div>
          </div>

          {/* CENTER ARROW CONNECTOR */}
          <div
            style={{
              width: 110,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 10,
              opacity: transferProg,
              transform: `translateY(-135px) translateX(${(1 - transferProg) * -14}px)`,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: "50%",
                backgroundColor: isSaved ? COLORS.emeraldBg : COLORS.surfaceElevated,
                border: `1.5px solid ${
                  isSaved ? COLORS.emeraldBorder : COLORS.white
                }`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ArrowRight
                size={24}
                color={isSaved ? COLORS.emeraldBright : COLORS.white}
              />
            </div>
            <span
              style={{
                fontFamily: MONO_FONT,
                fontSize: 13,
                color: isSaved ? COLORS.emeraldBright : COLORS.textSecondary,
                textAlign: "center",
              }}
            >
              PASTE ONCE
            </span>
          </div>

          {/* RIGHT: Friendly Social Profile Bio Card */}
          <div
            style={{
              ...profileEnter,
              flex: 1,
              borderRadius: 30,
              backgroundColor: COLORS.surface,
              border: `1.5px solid ${
                isSaved ? COLORS.emeraldBorder : COLORS.borderStrong
              }`,
              boxShadow: isSaved
                ? "0 28px 80px rgba(16,185,129,0.14)"
                : "0 28px 80px rgba(0,0,0,0.65)",
              padding: "32px 36px",
              display: "flex",
              flexDirection: "column",
              gap: 24,
            }}
          >
            {/* Platform Switcher Pills */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                paddingBottom: 18,
                borderBottom: `1px solid ${COLORS.border}`,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {["Instagram", "X / Twitter", "Facebook", "LinkedIn"].map(
                  (name, i) => (
                    <span
                      key={name}
                      style={{
                        padding: "7px 14px",
                        borderRadius: 999,
                        fontSize: 15,
                        fontWeight: i === 0 ? 600 : 500,
                        backgroundColor:
                          i === 0 ? COLORS.white : COLORS.surfaceRecessed,
                        color: i === 0 ? COLORS.bg : COLORS.textMuted,
                        border: `1px solid ${
                          i === 0 ? COLORS.white : COLORS.border
                        }`,
                      }}
                    >
                      {name}
                    </span>
                  ),
                )}
              </div>
              <span
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 13,
                  color: COLORS.textMuted,
                }}
              >
                OR PUBLIC POST
              </span>
            </div>

            {/* Profile Identity Header */}
            <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
              <div
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: "50%",
                  overflow: "hidden",
                  border: `2px solid ${
                    isSaved ? COLORS.emeraldBright : COLORS.borderStrong
                  }`,
                  flexShrink: 0,
                }}
              >
                <Img
                  src={staticFile("videocall-person.jpg")}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    objectPosition: "50% 28%",
                    transform: "scale(1.45)",
                  }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    style={{
                      fontSize: 30,
                      fontWeight: 700,
                      color: COLORS.white,
                      letterSpacing: "-0.02em",
                    }}
                  >
                    Alex Chen
                  </span>
                  {isSaved && (
                    <CheckCircle2 size={24} color={COLORS.emeraldBright} />
                  )}
                </div>
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 17,
                    color: COLORS.textSecondary,
                  }}
                >
                  @alexchen · 1,240 followers
                </span>
              </div>
            </div>

            {/* Bio Field with Animated Public Key Paste */}
            <div
              style={{
                borderRadius: 20,
                backgroundColor: COLORS.surfaceRecessed,
                border: `1.5px solid ${
                  isSaved
                    ? COLORS.emeraldBorder
                    : pasteProg > 0.05
                      ? COLORS.white
                      : COLORS.border
                }`,
                padding: "22px 26px",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 13,
                    letterSpacing: "0.08em",
                    color: COLORS.textMuted,
                  }}
                >
                  PROFILE BIO
                </span>
                {pasteProg > 0.05 && !isSaved && (
                  <span
                    style={{
                      fontFamily: MONO_FONT,
                      fontSize: 13,
                      color: COLORS.white,
                    }}
                  >
                    ADDING PUBLIC KEY…
                  </span>
                )}
              </div>

              <div
                style={{
                  fontSize: 21,
                  lineHeight: 1.55,
                  color: COLORS.textPrimary,
                }}
              >
                <div>Product designer &amp; coffee nerd</div>
                <div style={{ color: COLORS.textSecondary }}>San Francisco</div>
                <div
                  style={{
                    marginTop: 10,
                    minHeight: 38,
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  {typedKey.length > 0 && (
                    <span
                      style={{
                        fontFamily: MONO_FONT,
                        fontSize: 19,
                        padding: "6px 14px",
                        borderRadius: 10,
                        backgroundColor: isSaved
                          ? COLORS.emeraldBg
                          : "rgba(255,255,255,0.08)",
                        border: `1px solid ${
                          isSaved ? COLORS.emeraldBorder : COLORS.borderStrong
                        }`,
                        color: isSaved ? COLORS.emeraldBright : COLORS.white,
                      }}
                    >
                      {typedKey}
                      {pasteProg > 0.02 && pasteProg < 0.99 && (
                        <span style={{ opacity: 0.7 }}>|</span>
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Status Bar inside Profile */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                paddingTop: 4,
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 10,
                  fontSize: 18,
                  fontWeight: 600,
                  color: isSaved ? COLORS.emeraldBright : COLORS.textMuted,
                  opacity: isSaved ? savedProg : 0.7,
                }}
              >
                <Check size={20} strokeWidth={2.6} />
                <span>
                  {isSaved
                    ? "Public key live — anyone can verify @alexchen"
                    : "Add your 54-character tag once"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </CanvasBackdrop>
  );
};
