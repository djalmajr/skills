/** @jsxImportSource @revideo/2d/lib */
import {Img, Node, Rect, Txt, makeScene2D} from '@revideo/2d';
import {all, createRef, easeOutCubic, waitFor} from '@revideo/core';

import plan from '../plan.json';

const BRAND = plan.brand ?? '#111827';
const INK = plan.ink ?? '#F9FAFB';
const ACCENT = plan.accent ?? '#2563EB';
const MUTED = 'rgba(249,250,251,0.72)';
const FONT = plan.font ?? 'Inter, Helvetica, Arial, sans-serif';

const DURATION = plan.duration ?? {};
const TITLE_HOLD = DURATION.title ?? 2.5;
const KINETIC_HOLD = DURATION.kinetic ?? 1.6;
const END_HOLD = DURATION.endCard ?? 2.5;

const TITLE = plan.title?.length ? plan.title : ['Your title'];
const KINETIC = plan.kinetic ?? [];
const END = plan.endCard ?? {};

export default makeScene2D('motion', function* (view) {
  view.fill(BRAND);

  // ---- title ---------------------------------------------------------------
  const title = createRef<Node>();
  view.add(
    <Node ref={title} opacity={0} scale={0.9}>
      {TITLE.map((line, index) => (
        <Txt
          // Txt does not render \n: one node per line.
          text={line}
          fill={INK}
          fontFamily={FONT}
          fontWeight={700}
          fontSize={96}
          y={(index - (TITLE.length - 1) / 2) * 112}
        />
      ))}
    </Node>,
  );
  yield* all(title().opacity(1, 0.4), title().scale(1, 0.6, easeOutCubic));
  yield* waitFor(TITLE_HOLD);
  title().opacity(0);

  // ---- kinetic text --------------------------------------------------------
  for (const item of KINETIC) {
    const row = createRef<Node>();
    view.add(
      <Node ref={row} opacity={0} y={40}>
        <Txt
          text={item}
          fill={INK}
          fontFamily={FONT}
          fontWeight={600}
          fontSize={64}
        />
        <Rect width={320} height={6} y={72} fill={ACCENT} />
      </Node>,
    );
    yield* all(row().opacity(1, 0.3), row().y(0, 0.35, easeOutCubic));
    yield* waitFor(KINETIC_HOLD);
    row().opacity(0);
  }

  // ---- end card ------------------------------------------------------------
  const end = createRef<Node>();
  const hasLogo = Boolean(END.logo);
  view.add(
    <Node ref={end} opacity={0} scale={0.9}>
      {hasLogo ? (
        <Img src={END.logo as string} width={220} y={-170} />
      ) : null}
      <Txt
        text={END.title ?? 'Start here'}
        fill={INK}
        fontFamily={FONT}
        fontWeight={700}
        fontSize={84}
        y={hasLogo ? 40 : -40}
      />
      {END.subtitle ? (
        <Txt
          text={END.subtitle}
          fill={MUTED}
          fontFamily={FONT}
          fontWeight={500}
          fontSize={46}
          y={hasLogo ? 140 : 60}
        />
      ) : null}
    </Node>,
  );
  yield* all(end().opacity(1, 0.4), end().scale(1, 0.5, easeOutCubic));
  yield* waitFor(END_HOLD);
});
