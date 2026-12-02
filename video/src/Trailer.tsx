import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { C, SHOTS } from './brand';
import { Caption, Fonts, Mark, Shot } from './parts';

const ColdOpen = () => {
  const frame = useCurrentFrame();
  const mark = interpolate(frame, [6, 28], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const word = interpolate(frame, [22, 48], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const tag = interpolate(frame, [48, 70], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <Shot src={SHOTS.wide} push={1.04} />
      <AbsoluteFill style={{ background: 'rgba(23,23,23,.55)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
        <div style={{ opacity: mark, transform: `scale(${0.86 + mark * 0.14})` }}>
          <Mark size={132} />
        </div>
        <div
          style={{
            marginTop: 18,
            opacity: word,
            transform: `translateY(${(1 - word) * 24}px)`,
            color: C.cream,
            fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
            fontStyle: 'italic',
            fontWeight: 800,
            fontSize: 148,
            letterSpacing: '0.04em',
            lineHeight: 0.86,
            textTransform: 'uppercase',
          }}
        >
          ZERØ
          <br />
          SUM
        </div>
        <div
          style={{
            marginTop: 22,
            opacity: tag,
            color: C.cream,
            fontFamily: 'Barlow, sans-serif',
            fontWeight: 500,
            fontSize: 28,
            letterSpacing: '0.08em',
          }}
        >
          Everyone enters. One remains.
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const EndCard = () => {
  const frame = useCurrentFrame();
  const inO = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.ink, alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
      <div style={{ opacity: inO, textAlign: 'center' }}>
        <Mark size={120} />
        <div
          style={{
            marginTop: 16,
            color: C.cream,
            fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
            fontStyle: 'italic',
            fontWeight: 800,
            fontSize: 120,
            letterSpacing: '0.04em',
            lineHeight: 0.86,
          }}
        >
          ZERØ SUM
        </div>
        <div
          style={{
            marginTop: 22,
            color: C.lime,
            fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
            fontStyle: 'italic',
            fontWeight: 800,
            letterSpacing: '0.18em',
            fontSize: 32,
          }}
        >
          ZEROSUM.FUN
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Beat = ({ src, kicker, title }: { src: string; kicker: string; title: string }) => (
  <AbsoluteFill>
    <Shot src={src} />
    <Caption kicker={kicker} title={title} />
  </AbsoluteFill>
);

const Hook = () => {
  const frame = useCurrentFrame();
  const lines = ['32 FIGHTERS', 'ONE ISLAND', 'THE RING CLOSES', 'ONE REMAINS'];
  const cuts = [SHOTS.fly, SHOTS.fight, SHOTS.map, SHOTS.ring, SHOTS.ground, SHOTS.menu, SHOTS.drop];
  const cut = Math.min(cuts.length - 1, Math.floor(frame / 12));
  const line = lines[Math.min(lines.length - 1, Math.floor(frame / 22))];
  const pop = interpolate(frame % 12, [0, 4], [1.04, 1], { extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill>
      <Shot src={cuts[cut]} push={1.02} />
      <AbsoluteFill style={{ background: 'rgba(23,23,23,.28)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
        <div
          style={{
            transform: `scale(${pop})`,
            color: C.cream,
            fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
            fontStyle: 'italic',
            fontWeight: 800,
            fontSize: 120,
            letterSpacing: '-0.02em',
            textTransform: 'uppercase',
            textAlign: 'center',
            lineHeight: 0.9,
            textShadow: '0 10px 30px rgba(0,0,0,.5)',
            padding: '0 80px',
          }}
        >
          {line}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const Trailer = () => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Fonts />
    <Audio src={staticFile('audio/bed.wav')} />
    <Sequence from={0} durationInFrames={90}>
      <ColdOpen />
    </Sequence>
    <Sequence from={90} durationInFrames={102}>
      <Beat src={SHOTS.drop} kicker="Drop in" title="One island." />
    </Sequence>
    <Sequence from={192} durationInFrames={102}>
      <Beat src={SHOTS.ground} kicker="The ground" title="Take the road." />
    </Sequence>
    <Sequence from={294} durationInFrames={108}>
      <Beat src={SHOTS.fight} kicker="Fight" title="Every shot counts." />
    </Sequence>
    <Sequence from={402} durationInFrames={108}>
      <Beat src={SHOTS.ring} kicker="The ring" title="Stay inside." />
    </Sequence>
    <Sequence from={510} durationInFrames={90}>
      <Beat src={SHOTS.map} kicker="Last one" title="One remains." />
    </Sequence>
    <Sequence from={600} durationInFrames={210}>
      <Hook />
    </Sequence>
    <Sequence from={810} durationInFrames={90}>
      <EndCard />
    </Sequence>
  </AbsoluteFill>
);
