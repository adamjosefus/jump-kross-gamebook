import type { State } from './types.ts';

/**
 * Looks of one segment; the player maps each theme to its own styles.
 *
 * The order is part of the API's compact wire format (a segment's theme is sent as its index), so a
 * new theme goes at the end: a phone still on the previous build would read a moved one wrongly.
 */
export const THEMES = ['default', 'intro', 'green', 'red', 'letter', 'description'] as const;
export type Theme = (typeof THEMES)[number];

/** One segment of markdown. */
export interface Segment {
  readonly theme?: Theme;
  /**
   * A picture above the text, as the source of one `<svg>` element. `currentColor` takes the color
   * of the segment's text. Inserted into the page as it is, so it must come from the story's author.
   */
  readonly svg?: string;
  readonly content: string;
  /**
   * Text of the button leading from this segment to the next one; when missing or empty, it is a
   * round button with only an arrow. The last segment of a node has such a button only when a scan
   * follows.
   */
  readonly next?: string;
}

/** A plain string is a markdown segment in the default theme. */
export type SegmentEntry = string | Segment;

/** Falsy entries are skipped, so segments can be written as `condition && segment`. */
export type MaybeSegment = SegmentEntry | false | null | undefined;

/**
 * A function of the state, checked bivariantly like a method, so a story written for a specific
 * state type is still a `Story` the engine can run with any state.
 */
type StateFn<S, R> = { fn(state: S): R }['fn'];

/** Like `StateFn`, written for the team's state and the team itself, e.g. to use its name. */
type TeamFn<S, R> = { fn(state: S, team: Team): R }['fn'];

interface Action<S, K extends string> {
  readonly goto: K;
  /** Merged into the state when taken. */
  readonly nextState?: StateFn<S, Partial<S>>;
}

/** A button the team taps. */
export interface Choice<S, K extends string> extends Action<S, K> {
  /**
   * The button's text. Without one the button is the plain round arrow „Další“, as between the
   * segments, so the team moves on without a decision; a node then has no other choice.
   */
  readonly label?: string;
}

/** How a choice is named to the organisers: its text, or „Další“ for the plain arrow. */
export const choiceName = (choice: { readonly label?: string }): string => choice.label ?? 'Další';

/**
 * Taken by scanning the QR code numbered `code`. The team sees only a scan button, not which
 * codes the node accepts or where they lead. Several codes can hang side by side, so the team
 * decides by which one it scans.
 */
export interface ScanChoice<S, K extends string, C extends number = number> extends Action<S, K> {
  readonly code: C;
}

/** At least one item: a node always offers a way on. */
type NonEmpty<T> = readonly [T, ...T[]];

/**
 * A node's actions: a fixed list, or a function of the team's state and the team that gives the
 * list for them, so the options that depend on the state are written in one place. The function
 * gives at least one; an empty list, `undefined` or an empty item is an error of the story.
 */
export type ActionList<S, T> = NonEmpty<T> | TeamFn<S, NonEmpty<T>>;

interface NodeBase<S> {
  /** Makes the node the start, where every team begins with this state; a story has one. */
  readonly initialState?: S;
  /** The chapter from `chapters` the node belongs to; the time spent here counts towards it. */
  readonly chapter?: string;
  /** Evaluated once per render; the state does not change while a node is shown. */
  readonly segments: readonly MaybeSegment[] | TeamFn<S, readonly MaybeSegment[]>;
  readonly loginMessages?: never;
}

/** A node offers buttons or waits for a QR scan, never both; the intro and the outro are apart. */
export type StoryNode<S, K extends string, C extends number = number> =
  | (NodeBase<S> & {
      /**
       * Evaluated once per render, like `segments`, so a function has to give the same list for the
       * same state and team: a chosen button is found by its position in the list.
       */
      readonly choices: ActionList<S, Choice<S, K>>;
      readonly scans?: never;
      readonly scanTitle?: never;
      readonly scanText?: never;
    })
  | (NodeBase<S> & {
      readonly choices?: never;
      /** Like `choices`; the scanned code picks the one taken. */
      readonly scans: ActionList<S, ScanChoice<S, K, C>>;
      /** The heading of the scan screen; the player's default one without it. */
      readonly scanTitle?: string;
      /** The text under that heading; the player's default one without it. */
      readonly scanText?: string;
    });

/**
 * The intro: anyone sees it before scanning a team's login code, so there is no team and no state
 * and the segments are a plain list. The login leads on, to the start or to where the team is.
 */
export interface IntroNode {
  readonly initialState?: never;
  readonly chapter?: never;
  readonly segments: readonly MaybeSegment[];
  /** The heading of the login scan screen; the player's default one without it. */
  readonly scanTitle?: string;
  /** The text under that heading; the player's default one without it. */
  readonly scanText?: string;
  /** Notifications around scanning a team's login code; the default text where one is missing. */
  readonly loginMessages?: LoginMessages;
  readonly choices?: never;
  readonly scans?: never;
}

/** A text written as it is or for a team, e.g. to use its name. */
export type TeamText = string | ((team: Team) => string);

/** Notifications and the dialog around scanning a team's login code. */
export interface LoginMessages {
  /** After the device joins a team; the team is the one it joined. */
  readonly loggedIn?: TeamText;
  /** The device scanned the code of the team it already plays for. */
  readonly sameTeam?: TeamText;
  /** The scanned code does not belong to the game. */
  readonly foreignCode?: string;
  /** A code from `codes` scanned at the login instead of a team's. */
  readonly notTeamCode?: string;
  /** The code of a team that is no longer in the story. */
  readonly unknownTeam?: string;
  /**
   * The dialog before the device switches to another team whose code it scanned mid-game; the
   * team is the one the device plays for now.
   */
  readonly switchTitle?: TeamText;
  readonly switchText?: TeamText;
  readonly switchConfirm?: TeamText;
  readonly switchCancel?: TeamText;
}

/** The texts used where the story does not set its own. */
export const DEFAULT_LOGIN_MESSAGES = {
  loggedIn: (team: Team) => `Jste tým ${team.name}`,
  sameTeam: (team: Team) => `Už hrajete za tým ${team.name}.`,
  foreignCode: 'Tento QR kód nepatří ke hře.',
  notTeamCode: 'Nejdřív naskenujte přihlašovací kód týmu.',
  unknownTeam: 'Tento tým už ve hře není.',
  switchTitle: 'Přepnout na jiný tým?',
  switchText: (team: Team) =>
    `Naskenovali jste přihlašovací kód jiného týmu. Když přepnete, přihlásí se tento telefon za něj místo za tým ${team.name}.`,
  switchConfirm: 'Přepnout tým',
  switchCancel: (team: Team) => `Zůstat v týmu ${team.name}`,
} as const satisfies Required<LoginMessages>;

/** The login texts of the story, with the defaults filled in and written for the team. */
export const loginMessages = (story: Story, team: Team) => {
  const set = story.nodes[story.introNode]?.loginMessages;
  const text = (key: keyof LoginMessages): string => {
    const value = set?.[key] ?? DEFAULT_LOGIN_MESSAGES[key];
    return typeof value === 'function' ? value(team) : value;
  };

  return {
    loggedIn: text('loggedIn'),
    sameTeam: text('sameTeam'),
    foreignCode: text('foreignCode'),
    notTeamCode: text('notTeamCode'),
    unknownTeam: text('unknownTeam'),
    switchTitle: text('switchTitle'),
    switchText: text('switchText'),
    switchConfirm: text('switchConfirm'),
    switchCancel: text('switchCancel'),
  } as const satisfies Readonly<Record<keyof LoginMessages, string>>;
};

/** The outro: the game ends when a team arrives; the segments may use the state and the team. */
export interface OutroNode<S> {
  readonly initialState?: never;
  readonly chapter?: never;
  readonly segments: readonly MaybeSegment[] | TeamFn<S, readonly MaybeSegment[]>;
  readonly choices?: never;
  readonly scans?: never;
  readonly scanTitle?: never;
  readonly scanText?: never;
  readonly loginMessages?: never;
}

/** Any node of a story the engine runs. */
export type AnyNode = StoryNode<State, string> | IntroNode | OutroNode<State>;

/**
 * A printed QR code that moves teams on; teams scan it to take a QR choice. The name tells the
 * organisers where to put it and is printed on the card, so the players see it too: it must not
 * give away where a code leads.
 */
export interface QrCode {
  readonly id: number;
  readonly name: string;
}

/**
 * A named part of the story: a group of nodes whose time is measured together. The time of a
 * chapter that does not count is taken off the team's result, so the team is not ranked by it.
 */
export interface Chapter {
  readonly id: string;
  readonly name: string;
  /** False when the chapter's time is left out of the team's result. */
  readonly counts: boolean;
  /** The timer the chapter's time goes to: its `timer`, or its own id when it has none. */
  readonly timer: string;
}

/** What the teams' times are summed up by: chapters sharing a timer count together. */
export interface Timer {
  readonly key: string;
  readonly name: string;
}

/**
 * A chapter in the story's definition: a plain name counts towards the result, `{ name, counts:
 * false }` does not, e.g. the introduction or a lunch break. Chapters with the same `timer` are
 * measured together as well, e.g. parallel lines of which a team goes through one.
 */
export type ChapterDefinition =
  | string
  | { readonly name: string; readonly counts?: boolean; readonly timer?: string };

/** A team playing the game; its login QR code carries the id. */
export interface Team {
  readonly id: number;
  readonly name: string;
}

export interface Story {
  /** Teams, by id; the list is fixed for the game. */
  readonly teams: readonly Team[];
  /** QR codes that move teams on, by id. */
  readonly codes: readonly QrCode[];
  /** Chapters in definition order. */
  readonly chapters: readonly Chapter[];
  /** Every timer some chapter's time goes to, in the order of their first chapter. */
  readonly timers: readonly Timer[];
  /**
   * The timer names of the definition, by key as written, so the validation can find a name no
   * chapter's timer uses; missing in a story built without `defineStory`.
   */
  readonly timerNames?: Readonly<Record<string, string>>;
  /** The node anyone sees before scanning a team's login code; the same for every team. */
  readonly introNode: string;
  /** The node the game ends at. */
  readonly outroNode: string;
  /** Node ids in definition order. */
  readonly order: readonly string[];
  readonly nodes: Readonly<Record<string, AnyNode>>;
}

export interface StoryDefinition<
  S,
  K extends string,
  I extends K,
  O extends Exclude<K, I>,
  C extends number,
> {
  /** Teams: number → name. Each team gets a login QR code with its number. */
  readonly teams: Readonly<Record<number, string>>;
  /**
   * QR codes that move teams on: number → name, e.g. where it hangs. The name is printed on the
   * card, so the players see it too. Only these numbers can appear in `scans`.
   */
  readonly codes: Readonly<Record<C, string>>;
  /**
   * Named parts of the story whose time is measured: id → name, or `{ name, counts: false }` for
   * one left out of the team's result. A node joins one by its `chapter`.
   */
  readonly chapters?: Readonly<Record<string, ChapterDefinition>>;
  /** Names of the timers shared by chapters (key → name); a timer without one is its first chapter's. */
  readonly timers?: Readonly<Record<string, string>>;
  /**
   * The node shown before login, without any team or state: the story and the rules. After it
   * the player scans the team's code; a team that has not started yet begins at the start node.
   */
  readonly introNode: I;
  /** The node the game ends at; no choice leads on from it. */
  readonly outroNode: O;
  /**
   * The first part types the values, so arrow functions and literals get their types from it; the
   * second checks that the intro, the outro and the other nodes have their shapes. `NoInfer` keeps
   * TypeScript from guessing the ids from the nodes instead of from the keys, `introNode` and
   * `outroNode`.
   */
  readonly nodes: {
    readonly [Id in K]:
      | StoryNode<S, Exclude<NoInfer<K>, NoInfer<I>>, NoInfer<C>>
      | IntroNode
      | OutroNode<S>;
  } & NodeShapes<S, NoInfer<K>, NoInfer<I>, NoInfer<O>, NoInfer<C>>;
}

/**
 * Which node has to be the intro, which the outro, and which an ordinary node of the story. While
 * TypeScript still infers the ids it sees `I` as `string`; the first branch keeps the check out of
 * the way until then, otherwise every node would be typed as the intro and literals in the nodes
 * would lose their types.
 */
type NodeShapes<S, K extends string, I extends string, O extends string, C extends number> = {
  readonly [Id in K]: string extends I
    ? unknown
    : Id extends I
      ? IntroNode
      : Id extends O
        ? OutroNode<S>
        : StoryNode<S, Exclude<K, I>, C>;
};

/**
 * Defines the story. The first call fixes the state type, the second infers the node ids and the
 * code numbers, so a `goto` to a missing node or a scan of an unknown code is a type error.
 * `introNode` names the node shown before login and `outroNode` the one the game ends at.
 * `choices` are buttons, `scans` are QR codes from `codes`: `{ code: 1, goto: 'WELL' }` moves
 * the team on when it scans code 1.
 *
 * ```ts
 * defineStory<{ gold: number }>()({
 *   teams: { 1: 'Vlci', 2: 'Lišky' },
 *   codes: { 1: 'Studna' },
 *   introNode: 'INTRO',
 *   outroNode: 'OUTRO',
 *   nodes: {
 *     INTRO: { segments: ['# Hra\n\nNaskenujte kód svého týmu.'] },
 *     A: { initialState: { gold: 0 }, segments: ['Jděte ke studni.'], scans: [{ code: 1, goto: 'OUTRO' }] },
 *     OUTRO: { segments: (state, team) => [`Konec, týme ${team.name}. Máte ${state.gold} zlaťáků.`] },
 *   },
 * })
 * ```
 */
export const defineStory =
  <S extends State>() =>
  <K extends string, I extends K, O extends Exclude<K, I>, C extends number = never>({
    teams,
    codes,
    chapters = {},
    timers = {},
    introNode,
    outroNode,
    nodes,
  }: StoryDefinition<S, K, I, O, C>): Story => {
    const chapterList = Object.entries(chapters).map(([id, chapter]) =>
      typeof chapter === 'string'
        ? { id, name: chapter, counts: true, timer: id }
        : {
            id,
            name: chapter.name,
            counts: chapter.counts ?? true,
            timer: chapter.timer ?? id,
          },
    );
    return {
      teams: byId(teams),
      codes: byId(codes),
      chapters: chapterList,
      timers: chapterList
        .filter(
          (chapter, index) =>
            chapterList.findIndex((earlier) => earlier.timer === chapter.timer) === index,
        )
        .map((chapter) => ({
          key: chapter.timer,
          name: Object.hasOwn(timers, chapter.timer) ? timers[chapter.timer]! : chapter.name,
        })),
      timerNames: timers,
      introNode,
      outroNode,
      order: Object.keys(nodes),
      nodes,
    };
  };

const byId = (names: Readonly<Record<number, string>>) =>
  Object.entries<string>(names)
    .map(([id, name]) => ({ id: Number(id), name }))
    .toSorted((first, second) => first.id - second.id);

/**
 * Strips the indentation common to all lines, so content can be indented with the code. A first
 * line written right after the backtick has no indentation of its own and does not count; the
 * other lines would otherwise keep theirs, and four spaces are a code block in Markdown.
 */
export const dedent = (text: string): string => {
  const lines = text
    .replace(/^[ \t]*\n/, '')
    .trimEnd()
    .split('\n');
  const firstUnindented = !/^[ \t]*\n/.test(text) && !/^[ \t]/.test(lines[0] ?? '');
  const measured = firstUnindented ? lines.slice(1) : lines;
  const indents = measured
    .filter((line) => line.trim() !== '')
    .map((line) => /^[ \t]*/.exec(line)![0].length);
  const indent = indents.length === 0 ? 0 : Math.min(...indents);
  return lines
    .map((line, index) => (firstUnindented && index === 0 ? line : line.slice(indent)))
    .join('\n');
};
