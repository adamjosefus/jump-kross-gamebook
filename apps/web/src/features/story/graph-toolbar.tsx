import * as React from 'react';

import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** Which of the toolbars' menus is open, by its id; one at a time. */
const OpenMenuContext = React.createContext<
  | {
      readonly open: string | undefined;
      readonly setOpen: React.Dispatch<React.SetStateAction<string | undefined>>;
    }
  | undefined
>(undefined);

/**
 * Keeps one menu open at a time across all the toolbars inside, e.g. two bars over one canvas. A
 * `GraphToolbar` outside of one keeps its own menus so.
 */
export const ToolbarMenus = ({ children }: { readonly children: React.ReactNode }) => {
  const [open, setOpen] = React.useState<string>();
  return <OpenMenuContext value={{ open, setOpen }}>{children}</OpenMenuContext>;
};

/**
 * The `open` and `onOpenChange` of a menu in a `GraphToolbar`: opening it closes the one open
 * before. The toolbar catches the mouse over a canvas, so a click on another of its buttons does
 * not reach the open menu's outside and would leave both open.
 */
const useToolbarMenu = () => {
  const id = React.useId();
  const menus = React.use(OpenMenuContext);
  // Outside any toolbar the menu keeps its own state.
  if (menus === undefined) {
    return {};
  }

  const { open, setOpen } = menus;
  return {
    open: open === id,
    onOpenChange: (next: boolean) => {
      // A menu closing lets go only while it is still the open one: another may have opened.
      setOpen((current) => (next ? id : current === id ? undefined : current));
    },
  };
};

/** A dropdown menu in a `GraphToolbar`, the only one of its menus open while it is. */
export const ToolbarMenu = ({ children }: { readonly children: React.ReactNode }) => {
  const menu = useToolbarMenu();
  return <DropdownMenu {...menu}>{children}</DropdownMenu>;
};

/** Where a `FloatingBar` places itself over its canvas. */
export type BarCorner = 'top-left' | 'top-right';

const CORNER_PLACE: Readonly<Record<BarCorner, string>> = {
  'top-left': 'top-4 left-4',
  'top-right': 'top-4 right-4',
};

/**
 * A bar floating over a canvas, as in Figma, in the look of the pages' other floating panels: in a
 * `corner` of the canvas, or, without one, where the page puts it among its own panels.
 */
export const FloatingBar = ({
  corner,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'className' | 'children'> & {
  readonly corner?: BarCorner;
  readonly className?: string;
  readonly children: React.ReactNode;
}) => (
  <div
    {...props}
    className={cn(
      'pointer-events-auto flex shrink-0 items-center gap-1 rounded-lg border bg-background/80 p-1 text-sm text-muted-foreground shadow-md backdrop-blur-md',
      corner !== undefined &&
        `absolute z-10 max-w-[calc(100%-2rem)] overflow-x-auto ${CORNER_PLACE[corner]}`,
      className,
    )}
  >
    {children}
  </div>
);

/**
 * A toolbar floating over a canvas, as in Figma, in the look of the pages' other floating panels.
 * With `corner` it places itself in that corner of the canvas; without, the page puts it among
 * its own panels there. Its menus open downwards, one at a time.
 */
export const GraphToolbar = ({
  label,
  corner,
  className,
  children,
}: {
  /** What the toolbar is for, for screen readers. */
  readonly label: string;
  readonly corner?: BarCorner;
  readonly className?: string;
  readonly children: React.ReactNode;
}) => {
  const bar = (
    <FloatingBar
      role='toolbar'
      aria-label={label}
      {...(corner === undefined ? {} : { corner })}
      {...(className === undefined ? {} : { className })}
    >
      {children}
    </FloatingBar>
  );
  // Inside `ToolbarMenus` its menus take turns with the other bars' there.
  return React.use(OpenMenuContext) === undefined ? <ToolbarMenus>{bar}</ToolbarMenus> : bar;
};

/** A thin line between groups of tools. */
export const ToolbarSeparator = () => (
  <span className='mx-1 h-4 w-px shrink-0 bg-border' aria-hidden />
);

/**
 * One of a few ways, each an icon in the bar with the one chosen raised, so a click chooses. The
 * setting and the way are named in a tooltip under the icon.
 */
export const ToolbarSegments = <T extends string>({
  name,
  options,
  texts,
  icons,
  value,
  onChange,
}: {
  readonly name: string;
  readonly options: readonly T[];
  readonly texts: Readonly<Record<T, string>>;
  readonly icons: Readonly<Record<T, React.ReactNode>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
}) => (
  <div role='radiogroup' aria-label={name} className='flex shrink-0 items-center gap-0.5'>
    {options.map((option) => (
      <Tooltip key={option}>
        <TooltipTrigger asChild>
          <button
            type='button'
            role='radio'
            aria-checked={option === value}
            aria-label={`${name}: ${texts[option]}`}
            onClick={() => {
              onChange(option);
            }}
            className={cn(
              'flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-4',
              option === value
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground/70 hover:bg-muted/60 hover:text-foreground',
            )}
          >
            {icons[option]}
          </button>
        </TooltipTrigger>
        <TooltipContent side='bottom' sideOffset={6}>
          <span>
            <span className='text-muted-foreground'>{name}:</span> {texts[option]}
          </span>
        </TooltipContent>
      </Tooltip>
    ))}
  </div>
);
