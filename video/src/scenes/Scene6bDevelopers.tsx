import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { Check, Code2, ShieldCheck, Terminal, X } from "lucide-react";
import { CanvasBackdrop, MonoPill } from "../components/Primitives";
import { COLORS, enterProgress, enterSlideUp, MONO_FONT, MOTION } from "../theme";

export const Scene6bDevelopers: React.FC = () => {
  const frame = useCurrentFrame();

  const headerEnter = enterSlideUp(frame, 2, 16, MOTION.standard);
  const oldWayEnter = enterSlideUp(frame, 8, 18, MOTION.standard);
  const newWayEnter = enterSlideUp(frame, 18, 18, MOTION.standard);
  const terminalEnter = enterSlideUp(frame, 12, 20, MOTION.standard);

  // API response resolves quickly for the concise single-sentence beat
  const responseProg = enterProgress(frame, 58, MOTION.standard);
  const isResolved = responseProg > 0.25;

  return (
    <CanvasBackdrop
      accent="emerald"
      accentOpacity={interpolate(responseProg, [0, 1], [0.14, 0.28])}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          padding: "52px 100px",
          gap: 38,
        }}
      >
        {/* Top Heading */}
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
            <Code2 size={16} />
            For App Developers · No OAuth Monopolies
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
            Skip platform gatekeepers.{" "}
            <span style={{ color: COLORS.emeraldBright }}>
              Verify users in one call.
            </span>
          </h2>
        </div>

        {/* Main 2-Column Developer Showcase */}
        <div
          style={{
            width: "100%",
            maxWidth: 1560,
            display: "flex",
            alignItems: "stretch",
            gap: 34,
          }}
        >
          {/* Left Column: Old Gatekeepers vs NoAuth */}
          <div
            style={{
              width: 650,
              display: "flex",
              flexDirection: "column",
              gap: 22,
              flexShrink: 0,
            }}
          >
            {/* Without NoAuth / Big Tech Monopolies */}
            <div
              style={{
                ...oldWayEnter,
                borderRadius: 24,
                backgroundColor: COLORS.surface,
                border: `1.5px solid ${COLORS.dangerBorder}`,
                padding: "26px 30px",
                display: "flex",
                flexDirection: "column",
                gap: 16,
              }}
            >
              <div
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 14,
                  letterSpacing: "0.09em",
                  color: COLORS.dangerBright,
                }}
              >
                NO PLATFORM MONOPOLIES
              </div>

              {[
                "No OAuth app reviews or Meta / X / LinkedIn approvals",
                "No surprise API paywalls, rate cuts, or revoked keys",
                "No vendor lock-in or centralized login middlemen",
              ].map((item) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    fontSize: 20,
                    color: COLORS.textSecondary,
                    lineHeight: 1.35,
                  }}
                >
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      backgroundColor: COLORS.dangerBg,
                      border: `1px solid ${COLORS.dangerBorder}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <X size={15} color={COLORS.dangerBright} strokeWidth={2.6} />
                  </div>
                  <span>{item}</span>
                </div>
              ))}
            </div>

            {/* With NoAuth */}
            <div
              style={{
                ...newWayEnter,
                flex: 1,
                borderRadius: 24,
                backgroundColor: COLORS.surface,
                border: `1.5px solid ${COLORS.emeraldBorder}`,
                padding: "26px 30px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 16,
                boxShadow: "0 20px 60px rgba(16,185,129,0.08)",
              }}
            >
              <div
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 14,
                  letterSpacing: "0.09em",
                  color: COLORS.emeraldBright,
                }}
              >
                WITH NOAUTH · DROP-IN /AUTH
              </div>

              {[
                "Verify real social accounts & stop fake-email abuse",
                "Redirect or popup to noauth.uriv.me/auth in minutes",
                "Instant free API key · MIT open source · Self-hostable",
              ].map((item) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    fontSize: 20,
                    fontWeight: 500,
                    color: COLORS.textPrimary,
                    lineHeight: 1.35,
                  }}
                >
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      backgroundColor: COLORS.emeraldBg,
                      border: `1px solid ${COLORS.emeraldBorder}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Check
                      size={15}
                      color={COLORS.emeraldBright}
                      strokeWidth={2.8}
                    />
                  </div>
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Live API Call & Verified JSON Response */}
          <div
            style={{
              ...terminalEnter,
              flex: 1,
              borderRadius: 28,
              backgroundColor: "#0D0D0D",
              border: `1.5px solid ${
                isResolved ? COLORS.emeraldBorder : COLORS.borderStrong
              }`,
              boxShadow: isResolved
                ? "0 28px 80px rgba(16,185,129,0.14)"
                : "0 28px 80px rgba(0,0,0,0.7)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Terminal Title Bar */}
            <div
              style={{
                padding: "18px 26px",
                borderBottom: `1px solid ${COLORS.border}`,
                backgroundColor: "#121212",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Terminal size={18} color={COLORS.textSecondary} />
                <span
                  style={{
                    fontFamily: MONO_FONT,
                    fontSize: 16,
                    color: COLORS.white,
                    fontWeight: 600,
                  }}
                >
                  POST /api/verify
                </span>
              </div>

              <span
                style={{
                  fontFamily: MONO_FONT,
                  fontSize: 14,
                  padding: "5px 14px",
                  borderRadius: 999,
                  backgroundColor: isResolved
                    ? COLORS.emeraldBg
                    : "rgba(255,255,255,0.05)",
                  border: `1px solid ${
                    isResolved ? COLORS.emeraldBorder : COLORS.border
                  }`,
                  color: isResolved
                    ? COLORS.emeraldBright
                    : COLORS.textSecondary,
                }}
              >
                {isResolved ? "200 OK · 18ms" : "NO OAUTH REQUIRED"}
              </span>
            </div>

            {/* Request Block */}
            <div
              style={{
                padding: "26px 30px",
                fontFamily: MONO_FONT,
                fontSize: 19,
                lineHeight: 1.65,
                color: COLORS.textSecondary,
                borderBottom: `1px solid ${COLORS.border}`,
              }}
            >
              <div>
                <span style={{ color: COLORS.emeraldBright }}>curl</span>{" "}
                <span style={{ color: COLORS.white }}>
                  https://noauth.uriv.me/api/verify
                </span>{" "}
                \
              </div>
              <div style={{ paddingLeft: 20 }}>
                -H{" "}
                <span style={{ color: "#D4D4D8" }}>
                  &quot;X-API-Key: na_live_…&quot;
                </span>{" "}
                \
              </div>
              <div style={{ paddingLeft: 20 }}>
                -d{" "}
                <span style={{ color: "#A3A3A3" }}>
                  &apos;&#123; &quot;platform&quot;: &quot;
                  <span style={{ color: COLORS.white }}>twitter</span>&quot;,
                  &quot;handle&quot;: &quot;
                  <span style={{ color: COLORS.white }}>alexchen</span>&quot;,
                </span>
              </div>
              <div style={{ paddingLeft: 56, color: "#A3A3A3" }}>
                &quot;signature&quot;: &quot;
                <span style={{ color: COLORS.emeraldBright }}>pq1:8fK2…</span>
                &quot; &#125;&apos;
              </div>
            </div>

            {/* Verified JSON Response */}
            <div
              style={{
                flex: 1,
                padding: "26px 30px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                background: isResolved
                  ? "linear-gradient(180deg, rgba(16,185,129,0.07) 0%, rgba(13,13,13,0) 100%)"
                  : "transparent",
              }}
            >
              <div
                style={{
                  opacity: responseProg,
                  transform: `translateY(${(1 - responseProg) * 14}px)`,
                  fontFamily: MONO_FONT,
                  fontSize: 19,
                  lineHeight: 1.65,
                  color: COLORS.textSecondary,
                }}
              >
                <div>&#123;</div>
                <div style={{ paddingLeft: 24 }}>
                  &quot;authenticated&quot;:{" "}
                  <span style={{ color: COLORS.emeraldBright, fontWeight: 600 }}>
                    true
                  </span>
                  ,
                </div>
                <div style={{ paddingLeft: 24 }}>
                  &quot;postQuantum&quot;:{" "}
                  <span style={{ color: COLORS.emeraldBright, fontWeight: 600 }}>
                    true
                  </span>
                  ,
                </div>
                <div style={{ paddingLeft: 24 }}>
                  &quot;algorithm&quot;:{" "}
                  <span style={{ color: COLORS.white }}>
                    &quot;ml-dsa-65+ed25519&quot;
                  </span>
                  ,
                </div>
                <div style={{ paddingLeft: 24 }}>
                  &quot;verified&quot;:{" "}
                  <span style={{ color: COLORS.white }}>
                    [&quot;x/@alexchen&quot;, &quot;ig/@alexchen&quot;]
                  </span>
                </div>
                <div>&#125;</div>
              </div>

              <div
                style={{
                  opacity: responseProg,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingTop: 14,
                  borderTop: `1px solid ${COLORS.border}`,
                  fontFamily: MONO_FONT,
                  fontSize: 15,
                  color: COLORS.emeraldBright,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <ShieldCheck size={17} />
                  <span>Auth proof only — zero scraped profile data</span>
                </div>
                <span style={{ color: COLORS.textMuted }}>noauth.uriv.me/docs</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </CanvasBackdrop>
  );
};
