import React from "react";
import { AbsoluteFill, Sequence, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { SCENES, TRANSITION_FRAMES } from "./timeline";
import { Scene1Call } from "./scenes/Scene1Call";
import { Scene2VoiceClone } from "./scenes/Scene2VoiceClone";
import { Scene3Deepfake } from "./scenes/Scene3Deepfake";
import { Scene4NoAuthIntro } from "./scenes/Scene4NoAuthIntro";
import { Scene5KeyBio } from "./scenes/Scene5KeyBio";
import { Scene6IMVerify } from "./scenes/Scene6IMVerify";
import { Scene6bDevelopers } from "./scenes/Scene6bDevelopers";
import { Scene7Outro } from "./scenes/Scene7Outro";

const crossfade = () => (
  <TransitionSeries.Transition
    presentation={fade()}
    timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
  />
);

export const NoAuthExplainer: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: "#0A0A0A" }}>
      {/* Visual Timeline: Consistent crossfade transition family */}
      <TransitionSeries>
        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene1_call.durationInFrames}
        >
          <Scene1Call />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene2_voice_clone.durationInFrames}
        >
          <Scene2VoiceClone />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene3_deepfake.durationInFrames}
        >
          <Scene3Deepfake />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene4_noauth_intro.durationInFrames}
        >
          <Scene4NoAuthIntro />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene5_key_bio.durationInFrames}
        >
          <Scene5KeyBio />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene6_im_verify.durationInFrames}
        >
          <Scene6IMVerify />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene6b_developers.durationInFrames}
        >
          <Scene6bDevelopers />
        </TransitionSeries.Sequence>
        {crossfade()}

        <TransitionSeries.Sequence
          durationInFrames={SCENES.scene7_outro.durationInFrames}
        >
          <Scene7Outro />
        </TransitionSeries.Sequence>
      </TransitionSeries>

      {/* Subtle Dark Ambient Music Bed */}
      <Audio src={staticFile("audio/ambient_bed.mp3")} volume={0.28} />

      {/* Frame-Exact Voiceover Tracks */}
      {Object.values(SCENES).map((sc) => (
        <Sequence key={sc.id} from={sc.startFrame + sc.leadInFrames}>
          <Audio src={staticFile(sc.file)} volume={1.0} />
        </Sequence>
      ))}

      {/* Precision Sound Design Cues */}
      <Sequence from={SCENES.scene1_call.startFrame + 4}>
        <Audio src={staticFile("audio/sfx_call_pulse.mp3")} volume={0.36} />
      </Sequence>

      <Sequence from={SCENES.scene2_voice_clone.startFrame + 56}>
        <Audio src={staticFile("audio/sfx_glitch_clone.mp3")} volume={0.44} />
      </Sequence>

      <Sequence from={SCENES.scene3_deepfake.startFrame + 62}>
        <Audio src={staticFile("audio/sfx_scan_sweep.mp3")} volume={0.34} />
      </Sequence>

      <Sequence from={SCENES.scene4_noauth_intro.startFrame + 4}>
        <Audio src={staticFile("audio/sfx_shift_reveal.mp3")} volume={0.42} />
      </Sequence>

      {/* Subtle confirmation chime when public key is saved in bio */}
      <Sequence from={SCENES.scene5_key_bio.startFrame + 232}>
        <Audio src={staticFile("audio/sfx_verified.mp3")} volume={0.36} />
      </Sequence>

      {/* 6-digit code typing ticks & verified chime in IM chat */}
      <Sequence from={SCENES.scene6_im_verify.startFrame + 116}>
        <Audio src={staticFile("audio/sfx_code_ticks.mp3")} volume={0.42} />
      </Sequence>

      <Sequence from={SCENES.scene6_im_verify.startFrame + 282}>
        <Audio src={staticFile("audio/sfx_verified.mp3")} volume={0.55} />
      </Sequence>

      {/* Developer API response resolved chime */}
      <Sequence from={SCENES.scene6b_developers.startFrame + 58}>
        <Audio src={staticFile("audio/sfx_verified.mp3")} volume={0.4} />
      </Sequence>
    </AbsoluteFill>
  );
};
