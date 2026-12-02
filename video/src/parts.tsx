import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { C } from './brand';

export const Fonts = () => (
  <style>
    {`@font-face{font-family:'Barlow Condensed';font-style:italic;font-weight:800;src:url('${staticFile('fonts/barlow-condensed-latin-800-italic.woff2')}') format('woff2');}
      @font-face{font-family:'Barlow';font-style:normal;font-weight:500;src:url('${staticFile('fonts/barlow-latin-500-normal.woff2')}') format('woff2');}`}
  </style>
);

export const Mark = ({ size = 140 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden>
    <circle cx="32" cy="32" r="21" stroke={C.cream} strokeWidth="9" />
    <path d="M18.5 49.5 L45.5 14.5" stroke={C.lime} strokeWidth="8" strokeLinecap="round" />
  </svg>
);

export const Shot = ({ src, push = 1.06, position = 'center' }: { src: string; push?: number; position?: string }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const scale = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [1.02, push], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: 'hidden' }}>
      <Img
        src={staticFile(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: position,
          transform: `scale(${scale})`,
        }}
      />
      <AbsoluteFill
        style={{
          background: 'linear-gradient(180deg, rgba(23,23,23,.15) 0%, rgba(23,23,23,.05) 40%, rgba(23,23,23,.78) 100%)',
        }}
      />
    </AbsoluteFill>
  );
};

export const Caption = ({
  kicker,
  title,
  align = 'left',
}: {
  kicker: string;
  title: string;
  align?: 'left' | 'center';
}) => {
  const frame = useCurrentFrame();
  const y = interpolate(frame, [0, 8], [28, 0], { extrapolateRight: 'clamp' });
  const opacity = interpolate(frame, [0, 6], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <div
      style={{
        position: 'absolute',
        left: align === 'center' ? 0 : 96,
        right: align === 'center' ? 0 : 96,
        bottom: 88,
        textAlign: align,
        transform: `translateY(${y}px)`,
        opacity,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          justifyContent: align === 'center' ? 'center' : 'flex-start',
          color: C.lime,
          fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
          fontStyle: 'italic',
          fontWeight: 800,
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          fontSize: 28,
        }}
      >
        <span>{kicker}</span>
        <span style={{ width: 42, height: 3, background: C.lime, display: 'inline-block' }} />
      </div>
      <div
        style={{
          marginTop: 8,
          color: C.cream,
          fontFamily: 'Barlow Condensed, Arial Narrow, sans-serif',
          fontStyle: 'italic',
          fontWeight: 800,
          letterSpacing: '-0.02em',
          textTransform: 'uppercase',
          fontSize: 92,
          lineHeight: 0.9,
          textShadow: '0 8px 28px rgba(0,0,0,.45)',
        }}
      >
        {title}
      </div>
    </div>
  );
};
