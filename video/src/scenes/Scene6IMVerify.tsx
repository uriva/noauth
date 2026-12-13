import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import {
  ArrowRight,
  CheckCircle2,
  Globe,
  KeyRound,
  Lock,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import {
  CanvasBackdrop,
  MonoPill,
  NoAuthKeyIcon,
} from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

const CODE_DIGITS = ["4", "8", "2", " ", "9", "1", "7"];

export const Scene6IMVerify: React.FC = () => {
  const frame = useCurrentFrame();

  const headerEnter = enterSlideUp(frame, 2, 18, MOTION.standard);
  const leftPhoneEnter = enterSlideUp(frame, 10, 22, MOTION.hero);
  const rightPhoneEnter = enterSlideUp(frame, 16, 22, MOTION.hero);

  // IM Chat choreography synced to VO
  const msg1Enter = enterSlideUp(frame, 20, 14, MOTION.standard); // Sarah asks
  const msg2Enter = enterSlideUp(frame, 66, 14, MOTION.standard); // Alex replies
  const codeBubbleEnter = enterSlideUp(frame, 108, 16, MOTION.standard); // Alex sends 6-digit code

  // Code travels across IM from Alex -> Sarah
  const transferProg = enterProgress(frame, 152, 30);
  const sarahRecvEnter = enterSlideUp(frame, 170, 14, MOTION.standard);

  // Sarah checks code on NoAuth -> Matches private signature vs public key in bio
  const checkOpenProg = enterProgress(frame, 214, 22);
  const verifiedProg = enterProgress(frame, 282, MOTION.hero);
  const isVerified = verifiedProg > 0.25;

  const footerEnter = enterSlideUp(frame, 304, 12, MOTION.standard);

  return (
    <CanvasBackdrop
      accent="emerald"
      accentOpacity={interpolate(verifiedProg, [0, 1], [0.1, 0.3])}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
          height: "100%",
          padding: "46px 86px 50px",
        }}
      >
        {/* Top Header */}
        <div
          style={{
            ...headerEnter,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            textAlign: "center",
          }}
        >
          <MonoPill variant={isVerified ? "emerald" : "neutral"} dot>
            <MessageCircle size={16} />
            {isVerified
              ? "Identity Confirmed in Seconds"
              : "Step 2 · Confirm in Chat or on a Call"}
          </MonoPill>
          <h2
            style={{
              margin: 0,
              fontSize: 54,
              fontWeight: 700,
              letterSpacing: "-0.035em",
              color: COLORS.white,
            }}
          >
            Send a 6-digit code.{" "}
            <span
              style={{
                color: isVerified ? COLORS.emeraldBright : COLORS.textSecondary,
              }}
            >
              They verify it&apos;s really you.
            </span>
          </h2>
        </div>

        {/* Two Phones Talking on IM + Live NoAuth Match Bridge */}
        <div
          style={{
            width: "100%",
            maxWidth: 1680,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 30,
          }}
        >
          {/* LEFT PHONE: Alex (You) sending the 6-digit code in IM */}
          <div
            style={{
              ...leftPhoneEnter,
              width: 570,
              height: 600,
              borderRadius: 34,
              backgroundColor: COLORS.surface,
              border: `1.5px solid ${COLORS.borderStrong}`,
              boxShadow: "0 28px 80px rgba(0,0,0,0.7)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* IM Top Bar */}
            <div
              style={{
                padding: "20px 26px",
                borderBottom: `1px solid ${COLORS.border}`,
                backgroundColor: "#141414",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    backgroundColor: "#262626",
                    border: `1px solid ${COLORS.borderStrong}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 18,
                    fontWeight: 600,
                    color: COLORS.white,
                  }}
                >
                  S
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 20,
                      fontWeight: 600,
                      color: COLORS.white,
                    }}
                  >
                    Sarah
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: COLORS.emeraldBright,
                    }}
                  >
                    Direct Message · Online
                  </div>
                </div>
              </div>

              <span
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 13,
                  padding: "5px 12px",
                  borderRadius: 999,
                  backgroundColor: COLORS.surfaceRecessed,
                  border: `1px solid ${COLORS.border}`,
                  color: COLORS.textSecondary,
                }}
              >
                ALEX (YOU)
              </span>
            </div>

            {/* Chat Thread */}
            <div
              style={{
                flex: 1,
                padding: "24px 24px",
                display: "flex",
                flexDirection: "column",
                gap: 16,
                justifyContent: "flex-start",
              }}
            >
              {/* Incoming message from Sarah */}
              <div
                style={{
                  ...msg1Enter,
                  alignSelf: "flex-start",
                  maxWidth: "82%",
                  padding: "14px 18px",
                  borderRadius: "20px 20px 20px 6px",
                  backgroundColor: "#1C1C1E",
                  border: `1px solid ${COLORS.border}`,
                  fontSize: 18,
                  lineHeight: 1.4,
                  color: COLORS.textPrimary,
                }}
              >
                Hey Alex — quick check, is this really you before I wire the
                deposit?
              </div>

              {/* Outgoing reply from Alex */}
              <div
                style={{
                  ...msg2Enter,
                  alignSelf: "flex-end",
                  maxWidth: "78%",
                  padding: "14px 18px",
                  borderRadius: "20px 20px 6px 20px",
                  backgroundColor: COLORS.white,
                  color: COLORS.bg,
                  fontSize: 18,
                  fontWeight: 500,
                  lineHeight: 1.4,
                }}
              >
                Yep, it&apos;s me! Here&apos;s my NoAuth code:
              </div>

              {/* Outgoing 6-digit NoAuth Code Card Bubble */}
              <div
                style={{
                  ...codeBubbleEnter,
                  alignSelf: "flex-end",
                  width: "88%",
                  borderRadius: "22px 22px 6px 22px",
                  backgroundColor: COLORS.surfaceRecessed,
                  border: `1.5px solid ${COLORS.emeraldBorder}`,
                  padding: "18px 22px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  boxShadow: "0 14px 40px rgba(16,185,129,0.12)",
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
                      gap: 8,
                      fontFamily: MONO_FONT,
                      fontSize: 13,
                      color: COLORS.emeraldBright,
                    }}
                  >
                    <Lock size={14} />
                    <span>SIGNED WITH PRIVATE KEY</span>
                  </div>
                  <span
                    style={{
                      fontFamily: MONO_FONT,
                      fontSize: 12,
                      color: COLORS.textMuted,
                    }}
                  >
                    noauth.uriv.me
                  </span>
                </div>

                {/* 6-digit code digits */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    padding: "4px 0",
                  }}
                >
                  {CODE_DIGITS.map((digit, i) => {
                    if (digit === " ") {
                      return <div key={i} style={{ width: 14 }} />;
                    }
                    const dIdx = i > 3 ? i - 1 : i;
                    const dp = enterProgress(frame, 118 + dIdx * 4, 8);
                    return (
                      <div
                        key={i}
                        style={{
                          width: 48,
                          height: 58,
                          borderRadius: 12,
                          backgroundColor: "#141414",
                          border: `1px solid ${COLORS.borderStrong}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontFamily: MONO_FONT,
                          fontSize: 32,
                          fontWeight: 600,
                          color: COLORS.white,
                          opacity: dp,
                          transform: `translateY(${(1 - dp) * 6}px)`,
                        }}
                      >
                        {digit}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Bottom Device Indicator */}
            <div
              style={{
                padding: "14px 24px",
                borderTop: `1px solid ${COLORS.border}`,
                fontFamily: MONO_FONT,
                fontSize: 13,
                color: COLORS.textMuted,
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span>Alex&apos;s private key</span>
              <span style={{ color: COLORS.emeraldBright }}>Sent ✓✓</span>
            </div>
          </div>

          {/* CENTER: How NoAuth Matches Private Key <-> Public Bio Key */}
          <div
            style={{
              width: 340,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 18,
              flexShrink: 0,
            }}
          >
            {/* Code transfer pill */}
            <div
              style={{
                opacity: transferProg,
                transform: `translateX(${(1 - transferProg) * -16}px)`,
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 20px",
                borderRadius: 999,
                backgroundColor: isVerified
                  ? COLORS.emeraldBg
                  : COLORS.surfaceElevated,
                border: `1.5px solid ${
                  isVerified ? COLORS.emeraldBorder : COLORS.borderStrong
                }`,
                fontFamily: MONO_FONT,
                fontSize: 19,
                fontWeight: 600,
                letterSpacing: "0.12em",
                color: isVerified ? COLORS.emeraldBright : COLORS.white,
              }}
            >
              <span>482 917</span>
              <ArrowRight size={18} />
            </div>

            {/* Visual Key-Pair Match Card */}
            <div
              style={{
                opacity: checkOpenProg,
                transform: `translateY(${(1 - checkOpenProg) * 14}px)`,
                width: "100%",
                borderRadius: 22,
                backgroundColor: COLORS.surface,
                border: `1.5px solid ${
                  isVerified ? COLORS.emeraldBorder : COLORS.borderStrong
                }`,
                padding: "20px 22px",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  paddingBottom: 8,
                  borderBottom: `1px solid ${COLORS.border}`,
                }}
              >
                <NoAuthKeyIcon size={28} />
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 13,
                    color: isVerified
                      ? COLORS.emeraldBright
                      : COLORS.textSecondary,
                  }}
                >
                  {isVerified ? "KEY PAIR MATCHED" : "NOAUTH VERIFYING…"}
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  fontSize: 15,
                  color: COLORS.textPrimary,
                }}
              >
                <Lock size={15} color={COLORS.emeraldBright} />
                <span>Private key signature</span>
              </div>

              <div
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 13,
                  color: isVerified ? COLORS.emeraldBright : COLORS.textMuted,
                  textAlign: "center",
                  padding: "2px 0",
                }}
              >
                {isVerified ? "━━ ✓ VERIFIED MATCH ━━" : "━━ CHECKING BIO… ━━"}
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  fontSize: 15,
                  color: COLORS.textPrimary,
                }}
              >
                <Globe size={15} color={COLORS.white} />
                <span>Public key in @alexchen bio</span>
              </div>
            </div>
          </div>

          {/* RIGHT PHONE: Sarah checks the code & sees confirmed proof */}
          <div
            style={{
              ...rightPhoneEnter,
              width: 570,
              height: 600,
              borderRadius: 34,
              backgroundColor: COLORS.surface,
              border: `1.5px solid ${
                isVerified ? COLORS.emeraldBorder : COLORS.borderStrong
              }`,
              boxShadow: isVerified
                ? "0 28px 80px rgba(16,185,129,0.16)"
                : "0 28px 80px rgba(0,0,0,0.7)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Top Bar */}
            <div
              style={{
                padding: "20px 26px",
                borderBottom: `1px solid ${COLORS.border}`,
                backgroundColor: "#141414",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <NoAuthKeyIcon size={34} />
                <span
                  style={{
                    fontSize: 22,
                    fontWeight: 700,
                    letterSpacing: "-0.03em",
                  }}
                >
                  noauth
                </span>
              </div>

              <span
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 13,
                  padding: "5px 12px",
                  borderRadius: 999,
                  backgroundColor: isVerified
                    ? COLORS.emeraldBg
                    : COLORS.surfaceRecessed,
                  border: `1px solid ${
                    isVerified ? COLORS.emeraldBorder : COLORS.border
                  }`,
                  color: isVerified
                    ? COLORS.emeraldBright
                    : COLORS.textSecondary,
                }}
              >
                SARAH · CHECKING CODE
              </span>
            </div>

            {/* Body: Code Check Input + Verified Result Card */}
            <div
              style={{
                flex: 1,
                padding: "26px 28px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 18,
              }}
            >
              {/* Entered Code Display */}
              <div
                style={{
                  ...sarahRecvEnter,
                  borderRadius: 18,
                  backgroundColor: COLORS.surfaceRecessed,
                  border: `1.5px solid ${
                    isVerified ? COLORS.emeraldBorder : COLORS.borderStrong
                  }`,
                  padding: "16px 22px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <div
                    style={{
                      fontFamily: MONO_FONT,
                      fontSize: 12,
                      color: COLORS.textMuted,
                      marginBottom: 4,
                    }}
                  >
                    CODE FROM ALEX
                  </div>
                  <div
                    style={{
                      fontFamily: MONO_FONT,
                      fontSize: 32,
                      fontWeight: 600,
                      letterSpacing: "0.2em",
                      color: COLORS.white,
                    }}
                  >
                    482 917
                  </div>
                </div>

                <span
                  style={{
                    padding: "9px 18px",
                    borderRadius: 999,
                    backgroundColor: isVerified
                      ? COLORS.emeraldBg
                      : COLORS.white,
                    border: isVerified
                      ? `1px solid ${COLORS.emeraldBorder}`
                      : "none",
                    color: isVerified ? COLORS.emeraldBright : COLORS.bg,
                    fontSize: 15,
                    fontWeight: 600,
                  }}
                >
                  {isVerified ? "Verified ✓" : "Check"}
                </span>
              </div>

              {/* Result Card */}
              {!isVerified ? (
                <div
                  style={{
                    flex: 1,
                    opacity: checkOpenProg,
                    borderRadius: 22,
                    backgroundColor: COLORS.surfaceRecessed,
                    border: `1px solid ${COLORS.border}`,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 12,
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  <KeyRound size={32} color={COLORS.textSecondary} />
                  <div
                    style={{
                      fontSize: 20,
                      fontWeight: 600,
                      color: COLORS.white,
                    }}
                  >
                    Matching public key in bio…
                  </div>
                  <div
                    style={{
                      fontFamily: MONO_FONT,
                      fontSize: 14,
                      color: COLORS.textMuted,
                    }}
                  >
                    Reading @alexchen on Instagram &amp; X
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    flex: 1,
                    opacity: verifiedProg,
                    transform: `scale(${interpolate(verifiedProg, [0, 1], [0.96, 1])})`,
                    borderRadius: 22,
                    background:
                      "linear-gradient(180deg, rgba(16,185,129,0.14) 0%, rgba(11,11,11,0.95) 100%)",
                    border: `1.5px solid ${COLORS.emeraldBorder}`,
                    padding: "24px 26px",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 16,
                    textAlign: "center",
                  }}
                >
                  {/* Verified Avatar + Badge */}
                  <div style={{ position: "relative" }}>
                    <div
                      style={{
                        width: 78,
                        height: 78,
                        borderRadius: "50%",
                        overflow: "hidden",
                        border: `2.5px solid ${COLORS.emeraldBright}`,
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
                    <div
                      style={{
                        position: "absolute",
                        right: -4,
                        bottom: -4,
                        width: 30,
                        height: 30,
                        borderRadius: "50%",
                        backgroundColor: COLORS.bg,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <CheckCircle2 size={26} color={COLORS.emeraldBright} />
                    </div>
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: 30,
                        fontWeight: 700,
                        letterSpacing: "-0.025em",
                        color: COLORS.emeraldBright,
                      }}
                    >
                      Confirmed — Really Alex
                    </div>
                    <div
                      style={{
                        marginTop: 6,
                        fontFamily: MONO_FONT,
                        fontSize: 16,
                        color: COLORS.textPrimary,
                      }}
                    >
                      @alexchen · Instagram &amp; X bio matched
                    </div>
                  </div>

                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "8px 16px",
                      borderRadius: 999,
                      backgroundColor: COLORS.emeraldBg,
                      border: `1px solid ${COLORS.emeraldBorder}`,
                      fontFamily: MONO_FONT,
                      fontSize: 13,
                      color: COLORS.emeraldBright,
                    }}
                  >
                    <ShieldCheck size={15} />
                    <span>PRIVATE KEY SIGNATURE VALID</span>
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                padding: "14px 24px",
                borderTop: `1px solid ${COLORS.border}`,
                fontFamily: MONO_FONT,
                fontSize: 13,
                color: COLORS.textMuted,
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span>noauth.uriv.me</span>
              <span>No account needed to check</span>
            </div>
          </div>
        </div>

        {/* Bottom Plain-English Takeaway */}
        <div
          style={{
            ...footerEnter,
            display: "inline-flex",
            alignItems: "center",
            gap: 12,
            padding: "12px 26px",
            borderRadius: 999,
            backgroundColor: COLORS.surface,
            border: `1px solid ${COLORS.emeraldBorder}`,
            fontSize: 18,
            color: COLORS.textPrimary,
          }}
        >
          <ShieldCheck size={20} color={COLORS.emeraldBright} />
          <span>
            Works for calls, video chats, or DMs —{" "}
            <strong style={{ color: COLORS.emeraldBright }}>
              no password, no profile data stored, free &amp; open source.
            </strong>
          </span>
        </div>
      </div>
    </CanvasBackdrop>
  );
};
