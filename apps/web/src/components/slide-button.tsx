import { IconArrowRight, IconChevronRight } from '@tabler/icons-react';
import * as React from 'react';

import { PLAYER_BUTTON_HEIGHT } from '@/components/action-button';
import { hapticLight, hapticStrong } from '@/lib/haptics';
import { cn } from '@/lib/utils';

/** Part of the track the thumb has to travel before letting go confirms. */
const THRESHOLD = 0.9;

type Stage = 'idle' | 'confirmed' | 'pending';

const Label = ({ id, children }: { readonly id?: string; readonly children: React.ReactNode }) => (
  <span
    id={id}
    data-slot='slide-button-label'
    className='flex-1 px-16 py-2 text-center text-xl leading-tight font-medium text-pretty'
  >
    {children}
  </span>
);

/**
 * A button that has to be slid to the end, like dismissing an alarm on a phone, so a choice is
 * never made by a stray tap. At rest only the chevron shows, in the text's color. While sliding,
 * the thumb appears, is as high as the track and grows until it fills it. After confirming, it
 * stays full while `disabled` (the move is being sent) and returns when it is enabled again. A long
 * label wraps and the track grows with it; at rest the invisible thumb stays a circle in the middle
 * of its height. The label stays readable over the thumb: a second copy in the thumb's text color
 * is clipped to the thumb. A touch swaps the thumb's chevron for an arrow at the end of the track,
 * showing where to slide; the thumb covers that arrow and a copy clipped to it takes over.
 * The thumb can be grabbed beyond its visible edge, most of all to the sides.
 */
export const SlideButton = ({
  children,
  onConfirm,
  disabled = false,
  className,
}: {
  readonly children: React.ReactNode;
  readonly onConfirm: () => void;
  readonly disabled?: boolean;
  readonly className?: string;
}) => {
  const track = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<{
    readonly from: number;
    readonly max: number;
    readonly offset: number;
    /** Where a pressed thumb that has not moved ends, in px, so that it is a circle. */
    readonly pressedEnd: number;
  }>();
  const [stage, setStage] = React.useState<Stage>('idle');
  // So the click at the end comes once per arrival, not on every move past the threshold.
  const atEnd = React.useRef(false);
  // Waits for the move to start and to finish; then the thumb can return.
  if (stage === 'confirmed' && disabled) {
    setStage('pending');
  }

  if (stage === 'pending' && !disabled) {
    setStage('idle');
  }

  const progress =
    stage === 'idle' ? (drag === undefined ? 0 : drag.offset / Math.max(drag.max, 1)) : 1;

  const confirm = () => {
    setStage('confirmed');
    onConfirm();
  };

  // Whether the click that comes next ends a press of a finger or a mouse on the thumb.
  const pressedByPointer = React.useRef(false);

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    pressedByPointer.current = true;
    if (disabled || stage !== 'idle' || track.current === null) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const max = track.current.clientWidth - event.currentTarget.offsetWidth - 8;
    // The pressed thumb overlaps the border, so it is as high as the track with it.
    setDrag({ from: event.clientX, max, offset: 0, pressedEnd: track.current.clientHeight + 1 });
    atEnd.current = false;
    hapticLight();
  };

  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (drag === undefined) {
      return;
    }

    const offset = Math.min(Math.max(event.clientX - drag.from, 0), drag.max);
    setDrag({ ...drag, offset });
    const arrived = offset >= drag.max * THRESHOLD;
    if (arrived && !atEnd.current) {
      hapticStrong();
    }

    atEnd.current = arrived;
  };

  const onPointerUp = () => {
    if (drag === undefined) {
      return;
    }

    setDrag(undefined);
    if (drag.offset >= drag.max * THRESHOLD) {
      confirm();
    }
  };

  /**
   * A screen reader cannot slide: VoiceOver's and TalkBack's double tap activates the button, and
   * so do Enter and Space. Such a click comes without a press on the thumb, or with no clicks
   * counted (`detail` 0), and confirms; the click that follows a real tap or a slide is left to the
   * pointer handlers, so a stray tap still confirms nothing.
   */
  const onClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    const fromPointer = pressedByPointer.current;
    pressedByPointer.current = false;
    if ((fromPointer && event.detail !== 0) || disabled || stage !== 'idle') {
      return;
    }

    hapticStrong();
    confirm();
  };

  // Keyboards cannot slide; the right arrow or End is the deliberate equivalent.
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === 'ArrowRight' || event.key === 'End') && !disabled && stage === 'idle') {
      hapticStrong();
      confirm();
    }
  };

  // Screen readers read the choice's text as the button's name; the slide is only described.
  const labelId = React.useId();
  const hintId = React.useId();
  const active = drag !== undefined || stage !== 'idle';
  // Where the thumb ends, from the left edge of the track; a sliding thumb covers its border too.
  // At rest the thumb is 0.25rem from the edge and fills the track's height but 0.25rem on each side.
  const restEnd = drag === undefined ? '3.875rem' : `${drag.pressedEnd}px`;
  const thumbEnd = `(${restEnd} + ${progress} * (100% + 1px - ${restEnd}))`;
  // A press grows the thumb smoothly; once it moves, its end follows the finger at once.
  const pressed = drag?.offset === 0;

  return (
    <div
      ref={track}
      className={cn(
        PLAYER_BUTTON_HEIGHT,
        'relative flex items-center rounded-full border bg-muted/40 transition-opacity select-none',
        disabled && stage === 'idle' && 'opacity-50',
        className,
      )}
    >
      <Label id={labelId}>{children}</Label>
      {/* Where the thumb has to go; it lights up as the chevron fades and the thumb covers it. */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 flex aspect-square items-center justify-center text-foreground transition-opacity duration-150',
          !active && 'opacity-0',
        )}
      >
        <IconArrowRight className='size-5' />
      </span>
      <button
        type='button'
        aria-labelledby={labelId}
        aria-describedby={hintId}
        disabled={disabled && stage === 'idle'}
        className={cn(
          'absolute flex cursor-grab touch-none items-center justify-end rounded-full pr-4.75 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing disabled:cursor-not-allowed',
          // An invisible margin around the thumb, so a finger catches it even slightly off. Up and
          // down only half of the least gap between two thumbs of stacked choices, so a touch
          // between them catches the nearer one.
          "before:absolute before:-inset-x-6 before:-inset-y-2.25 before:rounded-full before:content-['']",
          active
            ? '-top-px -bottom-px -left-px bg-primary text-primary-foreground shadow-sm'
            : 'top-[calc(50%-1.8125rem)] bottom-[calc(50%-1.8125rem)] left-1 bg-transparent text-foreground',
          drag === undefined
            ? 'transition-[top,bottom,left,right,background-color,box-shadow] duration-200 ease-out'
            : pressed
              ? 'transition-[top,bottom,left,right,background-color,box-shadow] duration-150 ease-out'
              : 'transition-[top,bottom,left,background-color,box-shadow] duration-150 ease-out',
        )}
        // The end is set directly, so a touch moves only the other three sides, not this one.
        style={{ right: `calc(100% - ${thumbEnd})` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          pressedByPointer.current = false;
          setDrag(undefined);
        }}
        onKeyDown={onKeyDown}
        onClick={onClick}
      >
        <IconChevronRight
          className={cn('size-5 transition-opacity duration-150', active && 'opacity-0')}
        />
      </button>
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center text-primary-foreground',
          drag === undefined && 'transition-[clip-path] duration-200 ease-out',
          pressed && 'transition-[clip-path] duration-150 ease-out',
        )}
        style={{ clipPath: `inset(-1px calc(100% - ${thumbEnd}) -1px -1px)` }}
      >
        <Label>{children}</Label>
        <span className='absolute inset-y-0 right-0 flex aspect-square items-center justify-center'>
          <IconArrowRight className='size-5' />
        </span>
      </div>
      <span id={hintId} className='sr-only'>
        Potvrdíte posunutím doprava nebo šipkou doprava.
      </span>
    </div>
  );
};
