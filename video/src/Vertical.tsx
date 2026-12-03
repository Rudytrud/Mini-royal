import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { C, SHOTS } from './brand';
import { Fonts, Mark, Shot } from './parts';

const VCaption = ({ kicker, title }: { kicker: string; title: string }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 6], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <div style={{ position: 'absolute', left: 56, right: 56, bottom: 160, opacity }}>
      <div
        style={{
          color: C.lime,
          fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
          fontStyle: 'italic',
          fontWeight: 800,
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          fontSize: 32,
        }}
      >
        {kicker}
      </div>
      <div
        style={{
          marginTop: 8,
          color: C.cream,
          fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
          fontStyle: 'italic',
          fontWeight: 800,
          fontSize: 92,
          lineHeight: 0.9,
          textTransform: 'uppercase',
          textShadow: '0 8px 24px rgba(0,0,0,.5)',
        }}
      >
        {title}
      </div>
    </div>
  );
};

const Cold = () => {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [8, 28], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      <Shot src={SHOTS.wide} push={1.05} position="center 40%" />
      <AbsoluteFill style={{ background: 'rgba(23,23,23,.5)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
        <div style={{ opacity: o, textAlign: 'center' }}>
          <Mark size={150} />
          <div
            style={{
              marginTop: 16,
              color: C.cream,
              fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
              fontStyle: 'italic',
              fontWeight: 800,
              fontSize: 120,
              lineHeight: 0.86,
              letterSpacing: '0.04em',
            }}
          >
            ZERØ
            <br />
            SUM
          </div>
          <div style={{ marginTop: 18, color: C.cream, fontFamily: 'Barlow, sans-serif', fontSize: 28 }}>
            Everyone enters. One remains.
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const End = () => (
  <AbsoluteFill style={{ background: C.ink, alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
    <div style={{ textAlign: 'center' }}>
      <Mark size={140} />
      <div
        style={{
          marginTop: 14,
          color: C.cream,
          fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
          fontStyle: 'italic',
          fontWeight: 800,
          fontSize: 108,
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
          letterSpacing: '0.16em',
          fontSize: 34,
        }}
      >
        ZEROSUM.FUN
      </div>
    </div>
  </AbsoluteFill>
);

const Hook = () => {
  const frame = useCurrentFrame();
  const lines = ['32 FIGHTERS', 'ONE ISLAND', 'THE RING CLOSES', 'ONE REMAINS'];
  const cuts = [SHOTS.fly, SHOTS.fight, SHOTS.map, SHOTS.ring, SHOTS.ground, SHOTS.menu, SHOTS.drop];
  const cut = Math.min(cuts.length - 1, Math.floor(frame / 12));
  const line = lines[Math.min(lines.length - 1, Math.floor(frame / 22))];
  return (
    <AbsoluteFill>
      <Shot src={cuts[cut]} position="center 42%" />
      <AbsoluteFill style={{ background: 'rgba(23,23,23,.3)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', padding: 48 }}>
        <div
          style={{
            color: C.cream,
            fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
            fontStyle: 'italic',
            fontWeight: 800,
            fontSize: 96,
            lineHeight: 0.9,
            textAlign: 'center',
            textTransform: 'uppercase',
          }}
        >
          {line}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const TrailerVertical = () => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Fonts />
    <Audio src={staticFile('audio/bed.wav')} />
    <Sequence from={0} durationInFrames={90}>
      <Cold />
    </Sequence>
    <Sequence from={90} durationInFrames={102}>
      <AbsoluteFill>
        <Shot src={SHOTS.drop} position="center 40%" />
        <VCaption kicker="Drop in" title="One island." />
      </AbsoluteFill>
    </Sequence>
    <Sequence from={192} durationInFrames={102}>
      <AbsoluteFill>
        <Shot src={SHOTS.ground} position="center 45%" />
        <VCaption kicker="The ground" title="Take the road." />
      </AbsoluteFill>
    </Sequence>
    <Sequence from={294} durationInFrames={108}>
      <AbsoluteFill>
        <Shot src={SHOTS.fight} position="center 50%" />
        <VCaption kicker="Fight" title="Every shot counts." />
      </AbsoluteFill>
    </Sequence>
    <Sequence from={402} durationInFrames={108}>
      <AbsoluteFill>
        <Shot src={SHOTS.ring} position="center 55%" />
        <VCaption kicker="The ring" title="Stay inside." />
      </AbsoluteFill>
    </Sequence>
    <Sequence from={510} durationInFrames={90}>
      <AbsoluteFill>
        <Shot src={SHOTS.map} position="center 50%" />
        <VCaption kicker="Last one" title="One remains." />
      </AbsoluteFill>
    </Sequence>
    <Sequence from={600} durationInFrames={210}>
      <Hook />
    </Sequence>
    <Sequence from={810} durationInFrames={90}>
      <End />
    </Sequence>
  </AbsoluteFill>
);
