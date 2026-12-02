import { Composition } from 'remotion';
import { DURATION, FPS } from './brand';
import { Trailer } from './Trailer';
import { TrailerVertical } from './Vertical';

export const RemotionRoot = () => (
  <>
    <Composition
      id="Trailer"
      component={Trailer}
      durationInFrames={DURATION}
      fps={FPS}
      width={1920}
      height={1080}
    />
    <Composition
      id="TrailerVertical"
      component={TrailerVertical}
      durationInFrames={DURATION}
      fps={FPS}
      width={1080}
      height={1920}
    />
  </>
);
