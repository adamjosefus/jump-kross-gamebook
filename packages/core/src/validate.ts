import {
  EmptyActionsError,
  introSegments,
  nodeOf,
  sampleTeam,
  segmentsOf,
  stateKey,
  unsoundStateKeys,
  type RenderedSegment,
} from './engine.ts';
import {
  attempt,
  exploreTeams,
  MAX_VISITS,
  multipleStartsProblem,
  NO_START_PROBLEM,
  truncatedProblem,
  unreachableProblem,
  visitKey,
  type Move,
  type PlayedVisit,
  type TeamExploration,
  type Visit,
} from './explore.ts';
import { isQrId, MAX_QR_ID } from './qr.ts';
import {
  choiceName,
  loginMessages,
  type AnyNode,
  type Choice,
  type ScanChoice,
  type Story,
  type Team,
} from './story.ts';
import type { State } from './types.ts';

export interface ValidateOptions {
  /**
   * Upper bound on explored (node, state) pairs per team; stories with counters could otherwise
   * explode.
   */
  readonly maxStates?: number;
}

const stateProblem = (where: string, state: State): readonly string[] => {
  const keys = unsoundStateKeys(state);
  return problemIf(
    keys.length > 0,
    `${where} má ve stavu hodnoty, které nejsou text, číslo ani ano/ne: ${keys.join(', ')}.`,
  );
};

const show = (state: State) => JSON.stringify(state);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const problemIf = (condition: boolean, problem: string): readonly string[] =>
  condition ? [problem] : [];

/** A self-closing `<svg/>` element. */
const SVG_SELF_CLOSING = /^<svg(?:\s[^>]*)?\/>$/;

/**
 * One whole `<svg>` element, closed or self-closing, and nothing beside it: no second `<svg` and no
 * `</svg>` before the last one. A mistake here would otherwise show only as a missing picture.
 */
const isSvgElement = (svg: string) => {
  const source = svg.trim();
  return (
    SVG_SELF_CLOSING.test(source) ||
    (/^<svg[\s>]/.test(source) &&
      source.endsWith('</svg>') &&
      source.lastIndexOf('<svg') === 0 &&
      source.indexOf('</svg>') === source.length - '</svg>'.length)
  );
};

const hasBadSvg = ({ svg }: RenderedSegment) => svg !== undefined && !isSvgElement(svg);
/** A picture is enough for a segment, it does not need text too. */
const isEmptySegment = ({ content, svg }: RenderedSegment) =>
  content.trim() === '' && svg === undefined;

/** The intro has no team and no state and leads on by the login, not by choices. */
const introProblems = (story: Story): readonly string[] => {
  const id = story.introNode;
  const intro = nodeOf(story, id);
  if (intro === undefined) {
    return [`Příběh nemá uzel úvodu ${id}.`];
  }

  // Story code: a text written for the team, or the segments, may throw.
  const messages = attempt(() => loginMessages(story, sampleTeam(story)));
  const segments = attempt(() => introSegments(story));

  return [
    ...problemIf(id === story.outroNode, `Úvod a konec je tentýž uzel ${id}.`),
    ...problemIf(intro.initialState !== undefined, `Úvod ${id} nesmí být start.`),
    ...problemIf(
      typeof intro.segments === 'function',
      `Úvod ${id} nemá tým ani stav, jeho segmenty nesmí být funkce.`,
    ),
    ...problemIf(
      intro.choices !== undefined || intro.scans !== undefined,
      `Úvod ${id} nesmí mít volby ani QR volby, dál vede kód týmu.`,
    ),
    ...problemIf(intro.scanTitle?.trim() === '', 'Úvod má prázdný titulek skeneru.'),
    ...problemIf(intro.scanText?.trim() === '', 'Úvod má prázdný text skeneru.'),
    ...(messages.ok
      ? Object.entries(messages.value).flatMap(([key, text]) =>
          problemIf(text.trim() === '', `Úvod má prázdný text přihlášení ${key}.`),
        )
      : [`Texty přihlášení v úvodu spadly: ${message(messages.error)}`]),
    ...(segments.ok
      ? segments.value.flatMap((segment, index) => [
          ...problemIf(isEmptySegment(segment), `Úvod má prázdný segment č. ${index + 1}.`),
          ...problemIf(hasBadSvg(segment), `Úvod má neplatné svg v segmentu č. ${index + 1}.`),
        ])
      : [`Obsah úvodu spadl: ${message(segments.error)}`]),
  ];
};

/** The outro ends the game, so nothing leads on from it. */
const outroProblems = (story: Story): readonly string[] => {
  const id = story.outroNode;
  const outro = nodeOf(story, id);
  if (outro === undefined) {
    return [`Příběh nemá uzel konce ${id}.`];
  }

  return [
    ...problemIf(outro.initialState !== undefined, `Konec ${id} nesmí být start.`),
    ...problemIf(
      outro.choices !== undefined || outro.scans !== undefined,
      `Konec ${id} nesmí mít volby ani QR volby.`,
    ),
  ];
};

/**
 * Every id in `order` has to be a node, once: the rest of the checks (and the engine) look the
 * nodes up by it. `defineStory` keeps them together; a story built by hand may not. Nodes outside
 * `order` are allowed, they are only played when a choice leads to them.
 */
const structureProblems = (story: Story): readonly string[] =>
  story.order.flatMap((id, index) => [
    ...problemIf(story.order.indexOf(id) !== index, `Uzel ${id} je v order dvakrát.`),
    ...problemIf(!Object.hasOwn(story.nodes, id), `Uzel ${id} z order není v nodes.`),
    // JavaScript puts integer keys first whatever the order they are written in, so the order
    // of the story (and with it the start) would not be the one in the file.
    ...problemIf(/^\d+$/.test(id), `Uzel ${id} má číselný název; pojmenujte ho slovem.`),
  ]);

/** The id goes into a QR code, which carries a positive integer of at most six digits. */
const idProblem = (what: string, id: number, name: string) =>
  problemIf(
    !isQrId(id),
    `${what} „${name}“ má neplatné číslo ${id}: musí být celé, od 1 do ${MAX_QR_ID}.`,
  );

const teamProblems = (story: Story): readonly string[] => [
  ...problemIf(story.teams.length === 0, 'Příběh nemá žádný tým.'),
  ...story.teams.flatMap(({ id, name }, index) => [
    ...idProblem('Tým', id, name),
    ...problemIf(name.trim() === '', `Tým ${id} nemá název.`),
    ...problemIf(
      story.teams.slice(0, index).some((earlier) => earlier.id === id),
      `Číslo týmu ${id} je použito dvakrát.`,
    ),
  ]),
];

/**
 * `offered` are the codes `scans` functions gave while the story was played; unless the play was
 * `complete`, a code it did not see may still be used, so unused codes are not reported then.
 */
const codeProblems = (
  story: Story,
  offered: ReadonlySet<number>,
  complete: boolean,
): readonly string[] => {
  const scanned = new Set([
    ...story.order.flatMap((id) => fixedScans(story.nodes[id]!)).map((scan) => scan.code),
    ...offered,
  ]);
  return [
    ...story.codes.flatMap(({ id, name }, index) => [
      ...idProblem('Kód', id, name),
      ...problemIf(name.trim() === '', `Kód ${id} nemá název.`),
      ...problemIf(
        story.codes.slice(0, index).some((earlier) => earlier.id === id),
        `Číslo kódu ${id} je použito dvakrát.`,
      ),
    ]),
    ...story.codes.flatMap(({ id, name }) =>
      problemIf(complete && !scanned.has(id), `Kód ${id} („${name}“) nepoužívá žádná QR volba.`),
    ),
  ];
};

/**
 * The ids of chapters name the columns of the results (`chapter_<id>_s`, `gap_<from>_<to>_s`), so
 * they are plain words: an id with an underscore could make the same column as another one.
 * `start` and `end` stand for the start and the end of the game in the columns of the gaps.
 */
const CHAPTER_ID = /^[A-Za-z][A-Za-z0-9]*$/;
const RESERVED_CHAPTER_IDS: readonly string[] = ['start', 'end'];

const chapterIdProblem = (id: string, name: string) => [
  ...problemIf(
    !CHAPTER_ID.test(id),
    `Kapitola „${name}“ má neplatné id „${id}“: smí mít jen písmena bez diakritiky a číslice a začínat písmenem.`,
  ),
  ...problemIf(
    RESERVED_CHAPTER_IDS.includes(id),
    `Kapitola „${name}“ nesmí mít id „${id}“, to označuje začátek nebo konec hry.`,
  ),
];

/** A node names a known chapter and every chapter has a node. */
const chapterProblems = (story: Story): readonly string[] => {
  const known = new Set(story.chapters.map((chapter) => chapter.id));
  const used = new Set(story.order.map((id) => story.nodes[id]!.chapter));
  return [
    ...story.order.flatMap((id) => {
      const chapter = story.nodes[id]!.chapter;
      return chapter === undefined
        ? []
        : problemIf(!known.has(chapter), `Uzel ${id} patří k neznámé kapitole ${chapter}.`);
    }),
    ...story.chapters.flatMap(({ id, name, timer }) => [
      ...chapterIdProblem(id, name),
      // A timer names a column of the results too; one without its own key is checked as the id.
      ...problemIf(
        timer !== id && !CHAPTER_ID.test(timer),
        `Kapitola „${name}“ má neplatné stopky „${timer}“: smí mít jen písmena bez diakritiky a číslice a začínat písmenem.`,
      ),
      ...problemIf(name.trim() === '', `Kapitola ${id} nemá název.`),
      ...problemIf(!used.has(id), `Kapitola ${id} („${name}“) nemá žádný uzel.`),
    ]),
  ];
};

/**
 * A chapter's timer that is another chapter's id measures the two together, though nothing at the
 * other chapter says so; a shared timer gets a key of its own. Every name in `timers` belongs to a
 * timer some chapter uses, so a mistyped key does not leave the timer named after its chapter.
 */
const timerProblems = (story: Story): readonly string[] => [
  ...story.chapters.flatMap(({ id, name, timer }) =>
    story.chapters
      .filter((other) => other.id !== id && other.id === timer)
      .map(
        (other) =>
          `Kapitola „${name}“ má stopky „${timer}“, což je id kapitoly „${other.name}“; sdíleným stopkám dejte vlastní klíč a uveďte ho u všech kapitol, které je sdílejí.`,
      ),
  ),
  ...Object.entries(story.timerNames ?? {}).flatMap(([key, name]) => [
    ...problemIf(name.trim() === '', `Stopky „${key}“ mají prázdný název.`),
    ...problemIf(
      !story.chapters.some((chapter) => chapter.timer === key),
      `Stopky „${key}“ z timers nepoužívá žádná kapitola.`,
    ),
  ]),
];

/** A node's QR choices written as a list; a function's are known only when played. */
const fixedScans = (node: AnyNode): readonly ScanChoice<State, string>[] =>
  typeof node.scans === 'function' ? [] : (node.scans ?? []);

/** Codes and targets of a node's QR choices. */
const scanProblems = (
  story: Story,
  known: ReadonlySet<number>,
  id: string,
  scans: readonly ScanChoice<State, string>[],
): readonly string[] =>
  scans.flatMap(({ code, goto }) => [
    ...problemIf(!known.has(code), `QR volba v uzlu ${id} vede přes neznámý kód ${code}.`),
    ...problemIf(
      !Object.hasOwn(story.nodes, goto),
      `QR volba kódu ${code} v uzlu ${id} vede na neexistující uzel ${goto}.`,
    ),
    ...problemIf(goto === story.introNode, `QR volba kódu ${code} v uzlu ${id} vede na úvod.`),
  ]);

/** Labels and targets of a node's buttons. */
const choiceProblems = (
  story: Story,
  id: string,
  choices: readonly Choice<State, string>[],
): readonly string[] =>
  choices.flatMap((choice, index) => {
    const { label, goto } = choice;
    const name = choiceName(choice);
    return [
      ...(label === undefined
        ? problemIf(
            choices.length > 1,
            `Uzel ${id} má tlačítko „Další“ bez textu vedle dalších voleb; to může být jen jediná volba.`,
          )
        : label.trim() === ''
          ? [`Uzel ${id} má volbu s prázdným popiskem; pro tlačítko „Další“ popisek vynech.`]
          : problemIf(
              choices.slice(0, index).some((earlier) => earlier.label === label),
              `Uzel ${id} má dvě volby „${label}“.`,
            )),
      ...problemIf(
        !Object.hasOwn(story.nodes, goto),
        `Volba „${name}“ v uzlu ${id} vede na neexistující uzel ${goto}.`,
      ),
      ...problemIf(goto === story.introNode, `Volba „${name}“ v uzlu ${id} vede na úvod.`),
    ];
  });

/**
 * Problems of one node visible without playing: scan texts, labels, codes and targets. Choices and
 * QR choices from a function are known only when played, so `step` checks them.
 */
const nodeProblems = (
  story: Story,
  known: ReadonlySet<number>,
  id: string,
  node: AnyNode,
): readonly string[] => [
  ...problemIf(node.scanTitle?.trim() === '', `Uzel ${id} má prázdný titulek skeneru.`),
  ...problemIf(node.scanText?.trim() === '', `Uzel ${id} má prázdný text skeneru.`),
  ...scanProblems(story, known, id, fixedScans(node)),
  ...(typeof node.choices === 'function' ? [] : choiceProblems(story, id, node.choices ?? [])),
];

/**
 * A problem one team has. One found in a state names it, but the same problem in another state is
 * the same problem: `key` is its message without the state.
 */
interface Problem {
  readonly key: string;
  /** The message, naming the state when it was found in one. */
  readonly text: string;
  /** The state it was found in, by `stateKey`; missing when the problem has none. */
  readonly state?: string;
}

const plain = (text: string): Problem => ({ key: text, text });

/** A problem found in `state`; `write` puts ` ve stavu …` where the message names it. */
const inState = (state: State, write: (where: string) => string): Problem => ({
  key: write(''),
  text: write(` ve stavu ${show(state)}`),
  state: stateKey(state),
});

const contentProblemsOf = (
  id: string,
  node: AnyNode,
  state: State,
  team: Team,
): readonly Problem[] => {
  const segments = attempt(() => segmentsOf(node, state, team));
  return segments.ok
    ? [
        ...(segments.value.length === 0
          ? [inState(state, (where) => `Uzel ${id} nemá${where} žádný obsah.`)]
          : []),
        ...segments.value
          .flatMap((segment, index) => [
            ...problemIf(isEmptySegment(segment), `Uzel ${id} má prázdný segment č. ${index + 1}.`),
            ...problemIf(
              hasBadSvg(segment),
              `Uzel ${id} má neplatné svg v segmentu č. ${index + 1}.`,
            ),
            // After the last segment only a scan follows; buttons and the end have no „Další“.
            ...problemIf(
              segment.next !== undefined &&
                index === segments.value.length - 1 &&
                node.scans === undefined,
              `Uzel ${id} má next „${segment.next}“ v posledním segmentu, kde žádné takové tlačítko není.`,
            ),
          ])
          .map(plain),
      ]
    : [inState(state, (where) => `Obsah uzlu ${id}${where} spadl: ${message(segments.error)}`)];
};

/** How a button or a QR choice is named in messages. */
const moveName = ({ transition }: Move) =>
  'code' in transition ? `QR volby kódu ${transition.code}` : `volby „${choiceName(transition)}“`;

/** Checks one played (node, state) pair: its content and what it offers. */
const step = (
  story: Story,
  known: ReadonlySet<number>,
  team: Team,
  { node: id, state, offered, moves }: PlayedVisit,
): readonly Problem[] => {
  const node = story.nodes[id]!;
  const contentProblems = contentProblemsOf(id, node, state, team);
  if (id === story.outroNode) {
    return contentProblems;
  }

  if (!offered.ok) {
    const { error } = offered;
    return [
      ...contentProblems,
      error instanceof EmptyActionsError
        ? inState(
            state,
            (where) =>
              `Volby uzlu ${id} jsou${where} prázdné: ${error.list} musí dát aspoň jednu možnost.`,
          )
        : inState(state, (where) => `Volby uzlu ${id}${where} spadly: ${message(error)}`),
    ];
  }

  const { choices, scans } = offered.value;
  const codes = scans.map(({ code }) => code);
  return [
    ...contentProblems,
    ...(typeof node.choices === 'function' ? choiceProblems(story, id, choices) : []).map(plain),
    ...(typeof node.scans === 'function' ? scanProblems(story, known, id, scans) : []).map(plain),
    ...(moves.length === 0
      ? [
          inState(
            state,
            (where) => `Uzel ${id} je${where} slepá ulička: žádná volba není dostupná.`,
          ),
        ]
      : []),
    ...codes.flatMap((code, index) =>
      codes.slice(0, index).includes(code)
        ? [inState(state, (where) => `Uzel ${id} má${where} dvě QR volby pro kód ${code}.`)]
        : [],
    ),
    ...moves
      .flatMap((move) =>
        move.result === undefined
          ? []
          : move.result.ok
            ? stateProblem(`nextState ${moveName(move)} v uzlu ${id}`, move.result.value)
            : [`nextState ${moveName(move)} v uzlu ${id} spadl: ${message(move.result.error)}`],
      )
      .map(plain),
  ];
};

interface TeamCheck {
  readonly team: Team;
  /** In the order found, a problem of several states once for each. */
  readonly problems: readonly Problem[];
  /** Nodes reached in at least one state and checked there. */
  readonly reached: ReadonlySet<string>;
  /** The codes of the QR choices offered in at least one reached state. */
  readonly scanned: ReadonlySet<number>;
  /** The exploration hit `maxStates`, so what was not reached may still be reachable. */
  readonly truncated: boolean;
}

/** Checks every pair one team played, and what its way through the story leads to. */
const checkTeam = (
  story: Story,
  known: ReadonlySet<number>,
  { team, played, truncated }: TeamExploration,
  maxStates: number,
): TeamCheck => {
  // Within the limit every pair was played, so what cannot reach the end from here never will.
  const traps = truncated ? [] : trappedVisits(story, played);
  return {
    team,
    problems: [
      ...played.flatMap((visit) => step(story, known, team, visit)),
      ...(truncated ? [plain(truncatedProblem(maxStates))] : []),
      ...traps.map(({ node, state }) =>
        inState(
          state,
          (where) =>
            `Uzel ${node} je${where} past: odtud se nedá dojít na konec ${story.outroNode}.`,
        ),
      ),
    ],
    reached: new Set(played.map(({ node }) => node)),
    scanned: new Set(
      played
        .flatMap(({ offered }) => (offered.ok ? offered.value.scans : []))
        .map(({ code }) => code),
    ),
    truncated,
  };
};

/**
 * Played pairs with a way on but no way to the end: the team keeps choosing and never finishes. A
 * dead end (no way on) has its own problem, and when no pair reaches the end at all the end itself
 * is reported as unreachable, so neither is a trap.
 */
const trappedVisits = (story: Story, played: readonly PlayedVisit[]): readonly Visit[] => {
  const keys = new Map(played.map((visit) => [visit, visitKey(visit)]));
  const incoming = new Map<string, string[]>();
  for (const visit of played) {
    for (const target of visit.next.map(visitKey)) {
      incoming.set(target, [...(incoming.get(target) ?? []), keys.get(visit)!]);
    }
  }

  // Breadth-first search backwards from the end: the set and the queue are filled in place.
  const finishing = played
    .filter(({ node }) => node === story.outroNode)
    .map((visit) => keys.get(visit)!);
  if (finishing.length === 0) {
    return [];
  }

  const canFinish = new Set(finishing);
  const queue = [...finishing];
  // for...of reads the array's length on every step, so keys pushed while iterating are visited too.
  for (const key of queue) {
    for (const from of incoming.get(key) ?? []) {
      if (canFinish.has(from)) {
        continue;
      }

      canFinish.add(from);
      queue.push(from);
    }
  }

  return played.filter((visit) => !canFinish.has(keys.get(visit)!) && visit.next.length > 0);
};

/**
 * Each problem once, in the order found, whichever states and teams have it: the first state is
 * named and the other distinct states counted, and one that not every team has names the teams it
 * has.
 */
const mergeProblems = (checks: readonly TeamCheck[]): readonly string[] => {
  // Filled in place, an immutable version would copy the map for every problem.
  const merged = new Map<
    string,
    { readonly text: string; readonly states: Set<string>; readonly teams: Set<Team> }
  >();
  for (const { team, problems } of checks) {
    for (const { key, text, state } of problems) {
      const entry = merged.get(key) ?? { text, states: new Set<string>(), teams: new Set<Team>() };
      if (state !== undefined) {
        entry.states.add(state);
      }

      entry.teams.add(team);
      merged.set(key, entry);
    }
  }

  return [...merged.values()].map(({ text, states, teams }) => {
    const more = states.size - 1;
    const counted = more > 0 ? `${text} (a v dalších ${more} stavech)` : text;
    return teams.size === checks.length
      ? counted
      : `${counted} (týká se: ${checks
          .filter(({ team }) => teams.has(team))
          .map(({ team }) => team.name)
          .join(', ')})`;
  });
};

/**
 * Mistakes the type checker cannot see. Plays every (node, state) pair each team can reach from the
 * start and reports nodes nobody reaches, choices nobody can take, dead ends, traps (pairs from
 * which the end cannot be reached any more), empty segments and labels, segments that throw, bad team
 * and code numbers and two QR choices for one code. When some team has more pairs than
 * `maxStates`, what it did not play may still be reachable, so unreachable nodes and unused codes
 * are not reported.
 */
export const validateStory = (
  story: Story,
  { maxStates = MAX_VISITS }: ValidateOptions = {},
): readonly string[] => {
  // Everything below looks nodes up by `order`, so a story whose order names no node gets only
  // that reported.
  const structure = structureProblems(story);
  if (structure.length > 0) {
    return structure;
  }

  const starts = story.order.filter((id) => story.nodes[id]!.initialState !== undefined);
  const start = starts[0];
  if (start === undefined) {
    return [NO_START_PROBLEM];
  }

  const known = new Set(story.codes.map((qrCode) => qrCode.id));
  // The intro is played by nobody: the login leads from it to the start.
  const played = story.order.filter((id) => id !== story.introNode);
  const checks = exploreTeams(story, start, maxStates).map((exploration) =>
    checkTeam(story, known, exploration, maxStates),
  );
  const truncated = checks.some((check) => check.truncated);
  const reached = new Set(checks.flatMap((check) => [...check.reached]));
  const scanned = new Set(checks.flatMap((check) => [...check.scanned]));
  // A team that cannot reach the end while another can; an end nobody reaches is reported with
  // the other unreachable nodes.
  const stuck = checks.filter((check) => !check.truncated && !check.reached.has(story.outroNode));
  const endProblems =
    stuck.length === 0 || !reached.has(story.outroNode)
      ? []
      : [
          `Konec ${story.outroNode} je ze startu nedosažitelný: tým nemůže hru dohrát. (týká se: ${stuck.map(({ team }) => team.name).join(', ')})`,
        ];
  const problems = [
    ...problemIf(starts.length > 1, multipleStartsProblem(starts)),
    ...stateProblem(`Start ${start}`, story.nodes[start]!.initialState!),
    ...introProblems(story),
    ...outroProblems(story),
    ...teamProblems(story),
    ...codeProblems(story, scanned, !truncated),
    ...chapterProblems(story),
    ...timerProblems(story),
    ...played.flatMap((id) => nodeProblems(story, known, id, story.nodes[id]!)),
    ...mergeProblems(checks),
    ...endProblems,
    ...(truncated
      ? []
      : played.flatMap((id) => problemIf(!reached.has(id), unreachableProblem(id)))),
  ];
  // Several checks can raise the same problem; the first occurrence keeps its place.
  return [...new Set(problems)];
};
