import { encodeQr } from '@gamebook/core';
import { Effect } from 'effect';

import type { PrintableCode } from '../api.ts';
import type { GameContext } from './game-context.ts';

/** The printable QR codes of the teams and the story, part of the `Game` service. */
export const makeCodes = (context: GameContext) => {
  const { story, config, graph } = context;

  /**
   * The scan texts, each once, of the nodes whose scan screen takes the code; `null` for those
   * without a text of their own. Which nodes take it comes from the graph, which also knows the
   * codes `scans` functions give in the states the story reaches.
   */
  const scanTextsOf = (kind: PrintableCode['kind'], id: number): readonly (string | null)[] => {
    const nodes =
      kind === 'T'
        ? [story.nodes[story.introNode]]
        : Object.values(graph().nodes)
            .filter((node) => node.choices.some((choice) => choice.code === id))
            .map((node) => story.nodes[node.id]);
    return [
      ...new Set(nodes.flatMap((node) => (node === undefined ? [] : [node.scanText ?? null]))),
    ];
  };

  const codes = Effect.fn('Game.codes')(function* () {
    // Teams and codes come from the story, so their codes change only with a deploy.
    const entries: readonly {
      readonly kind: PrintableCode['kind'];
      readonly id: number;
      readonly label: string;
    }[] = [
      ...story.teams.map((team) => ({ kind: 'T' as const, id: team.id, label: team.name })),
      ...story.codes.map((qrCode) => ({ kind: 'L' as const, id: qrCode.id, label: qrCode.name })),
    ];
    return yield* Effect.promise(() =>
      Promise.all(
        entries.map(async (entry) => ({
          ...entry,
          code: await encodeQr(config.qrSecret, { kind: entry.kind, id: entry.id }),
          scanTexts: scanTextsOf(entry.kind, entry.id),
        })),
      ),
    );
  });

  return { codes };
};
