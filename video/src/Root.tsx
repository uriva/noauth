import React from "react";
import { Composition } from "remotion";
import { NoAuthExplainer } from "./NoAuthExplainer";
import { FPS, TOTAL_DURATION_FRAMES } from "./timeline";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="NoAuthExplainer"
      component={NoAuthExplainer}
      durationInFrames={TOTAL_DURATION_FRAMES}
      fps={FPS}
      width={1920}
      height={1080}
    />
  );
};
