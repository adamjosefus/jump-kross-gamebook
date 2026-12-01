import { defineStory } from '@gamebook/core';

/** What a team carries through the story: the start sets it, choices and scans change it. */
type State = {
  readonly coins: number;
};

/** The number of coins with the Czech word for "coins" in the right form, e.g. „5 mincí“. */
const coinsText = (count: number): string => {
  if (count >= 1 && count <= 4) {
    return `${count} mince`;
  }

  return `${count} mincí`;
};

/**
 * A short demo of what the gamebook can do: three parallel lines (the shop a team picks), choices
 * on the screen, QR scans that are choices too, one number in the state, `coins`, which both
 * choices and scans change, and chapters whose time is measured on its own.
 *
 * Every node is one whole part of the story: `segments` are its parts the players page through
 * (markdown, one segment each, optionally with a `theme`). A node leads on by an action, either by
 * `choices` (buttons) or by `scans`: the team scans one of the QR codes and goes where that code
 * leads. Several codes can hang side by side, so the team decides by which one it scans. The team
 * does not see which codes a node accepts, so the segments have to say where to go and which code
 * to scan.
 *
 * `teams` are the teams of the game and `codes` the QR codes that move teams on; the admin prints
 * their codes from here. In every shop the team scans the code on its door and earns the
 * shopkeeper's code with a task. `chapters` group the nodes into the parts of the story whose times
 * the admin compares in „Časy“; the time between two chapters, on the nodes of none (the way
 * home), is measured too. The time of „Doma“, the introduction, does not count towards the result.
 *
 * `introNode` is what anyone sees before scanning a team's code; then the team continues where it
 * is, or at START when it has not started yet. `outroNode` is where the game ends.
 */
export const story = defineStory<State>()({
  teams: {
    1: 'Klan I',
    2: 'Klan II',
    3: 'Klan III',
    4: 'Klan IV',
    5: 'Klan V',
    6: 'Klan VI',
    7: 'Klan VII',
    8: 'Klan VIII',
    9: 'Klan IX',
    10: 'Klan X',
    11: 'Klan XI',
    12: 'Klan XII',
    13: 'Klan XIII',
    14: 'Klan XIV',
    15: 'Klan XV',
  },
  introNode: 'INTRO',
  outroNode: 'OUTRO',
  // The names are printed on the cards, so they say where a code hangs or who has it, not where
  // it leads. A shop's code hangs on its door; the shopkeeper keeps the other one and hands it
  // over when the task is done.
  codes: {
    1: 'Pekárna',
    2: 'Zelinářství',
    3: 'Řeznictví',
    4: 'Autobusová zastávka',
    5: 'Park',
    6: 'Pekařka',
    7: 'Zelinář',
    8: 'Řezník',
  },
  // The time of the nodes of a chapter is summed up in the admin's „Časy“. The introduction does
  // not count towards the result; the way home belongs to no chapter, so it is the time between
  // „Nákup“ and „Večeře“.
  chapters: {
    home: { name: 'Doma', counts: false },
    shopping: 'Nákup',
    dinner: 'Večeře',
  },
  nodes: {
    INTRO: {
      scanTitle: 'Představte se prosím',
      scanText: 'Naskenujte kód svého klanu.',
      // Notifications around the login; a text left out falls back to the player's default one.
      loginMessages: {
        loggedIn: (team) => {
          return `Jste tým ${team.name}`;
        },
        sameTeam: (team) => {
          return `Už hrajete za tým ${team.name}.`;
        },
        foreignCode: 'Tento QR kód nepatří ke hře.',
        notTeamCode: 'Nejdřív naskenujte přihlašovací kód týmu.',
        unknownTeam: 'Tento tým už ve hře není.',
        switchTitle: 'Přepnout na jiný tým?',
        switchText: (team) => {
          return `Naskenovali jste přihlašovací kód jiného týmu. Když přepnete, přihlásí se tento telefon za něj místo za tým ${team.name}.`;
        },
        switchConfirm: 'Přepnout tým',
        switchCancel: (team) => {
          return `Zůstat v týmu ${team.name}`;
        },
      },
      segments: [
        {
          theme: 'intro',
          svg: `<svg width="230" height="70" viewBox="0 0 230 70">
        <path d="M16.6973 50H26.6973V10H36.6973V60H16.6973V50ZM46.6973 10H56.6973V50H66.6973V10H76.6973V60H46.6973V10ZM86.6973 12.6L97.0973 8.6L125.097 39L149.897 11.6C150.664 10.8333 151.547 10.25 152.547 9.85C153.547 9.41667 154.597 9.2 155.697 9.2C157.064 9.2 158.331 9.55 159.497 10.25C160.664 10.9167 161.581 11.8333 162.247 13C162.947 14.1667 163.297 15.4333 163.297 16.8V55.8C163.297 57.2 162.814 58.3833 161.847 59.35C160.881 60.3167 159.697 60.8 158.297 60.8C156.897 60.8 155.714 60.3167 154.747 59.35C153.781 58.3833 153.297 57.2 153.297 55.8V22.8L127.497 51C126.797 51.7333 125.964 52.1 124.997 52.1C124.031 52.1 123.197 51.7333 122.497 51L96.6973 22.8V60H86.6973V12.6ZM173.297 30C173.297 26 174.281 22.3167 176.247 18.95C178.247 15.55 180.947 12.85 184.347 10.85C187.747 8.85 191.464 7.83333 195.497 7.8C199.497 7.83333 203.181 8.85 206.547 10.85C209.947 12.85 212.631 15.55 214.597 18.95C216.564 22.3167 217.531 26 217.497 30C217.531 34 216.564 37.7 214.597 41.1C212.631 44.4667 209.947 47.15 206.547 49.15C203.181 51.15 199.497 52.1667 195.497 52.2C191.031 52.1 186.964 50.9 183.297 48.6V55.8C183.297 57.2 182.814 58.3833 181.847 59.35C180.881 60.3167 179.697 60.8 178.297 60.8C176.897 60.8 175.714 60.3167 174.747 59.35C173.781 58.3833 173.297 57.2 173.297 55.8V30ZM183.297 30C183.297 32.2 183.831 34.2333 184.897 36.1C185.997 37.9333 187.481 39.4 189.347 40.5C191.214 41.6 193.264 42.1667 195.497 42.2C197.697 42.1667 199.714 41.6 201.547 40.5C203.414 39.4 204.881 37.9333 205.947 36.1C207.014 34.2333 207.531 32.2 207.497 30C207.531 27.8 207.014 25.7833 205.947 23.95C204.881 22.0833 203.414 20.6 201.547 19.5C199.714 18.4 197.697 17.8333 195.497 17.8C193.264 17.8333 191.214 18.4 189.347 19.5C187.481 20.6 185.997 22.0833 184.897 23.95C183.831 25.7833 183.297 27.8 183.297 30Z" fill="currentColor" />
      </svg>`,
          content: `Kross 2027`,
        },
      ],
    },
    START: {
      chapter: 'home',
      initialState: { coins: 0 },
      segments: (state, team) => {
        return [
          {
            theme: 'description',
            content: `
## ${team.name}
Vítejte v ukázce.
        `,
          },
          {
            theme: 'intro',
            content: `
Tohle je krátké demo toho, co hra umí: rozhodnutí na displeji, skenování QR kódů, úkoly v obchodech a stav, který se podle toho mění.

Váš stav je jediné číslo: **mince**. Teď máte ${coinsText(state.coins)}.
      `,
          },
          {
            theme: 'intro',
            content: `
Hra vám měří čas od naskenování kódu klanu až do konce. Tenhle úvod se do výsledku nepočítá: dokud nahoře na obrazovce svítí knížka, čas stojí. Čtěte tedy v klidu.

V obchodech plníte úkoly. Kód na dveřích vás pustí dovnitř a za splněný úkol vám obsluha dá další kód.
      `,
          },
          {
            theme: 'intro',
            content: `
Je pátek odpoledne. Lednice je prázdná a peněženka taky.

Na stole leží obálka s výplatou. Kolik si vezmete s sebou na nákup?
      `,
          },
        ];
      },
      // Both buttons lead to the same node; they differ only in what they do to the state.
      choices: [
        {
          goto: 'NAKUP',
          label: 'Vzít si 20 mincí',
          nextState: () => {
            return { coins: 20 };
          },
        },
        {
          goto: 'NAKUP',
          label: 'Vzít si 30 mincí, dnes se to hodí',
          nextState: () => {
            return { coins: 30 };
          },
        },
      ],
    },
    // The team picks one of three shops by scanning its code: the three parallel lines of the story.
    NAKUP: {
      chapter: 'shopping',
      scanTitle: 'Kam na nákup?',
      scanText: 'Naskenujte kód obchodu, do kterého jdete.',
      segments: (state) => {
        return [
          `
V peněžence máte ${coinsText(state.coins)}.

Cestou míjíte tři obchody: pekárnu, zelináře a řeznictví. Do každého stihnete zajít jen jednou.

Dohodněte se, kam půjdete, a u vchodu naskenujte kód toho obchodu.
      `,
        ];
      },
      scans: [
        { code: 1, goto: 'PEKARNA' },
        { code: 2, goto: 'ZELINAR' },
        { code: 3, goto: 'REZNICTVI' },
      ],
    },

    // Line 1: the bakery. The door code led here; the baker's code, earned with a task, leads on.
    // The other shops work the same way.
    PEKARNA: {
      chapter: 'shopping',
      scanTitle: 'Uhodli jste?',
      scanText: 'Naskenujte kód, který vám dala pekařka.',
      segments: [
        `
Voní to tu čerstvým chlebem. Pekařka se usměje: „Prodám vám, až uhodnete, kolik druhů pečiva mám ve vitríně.“

Spočítejte to a řekněte jí výsledek. Za správnou odpověď vám dá kód.
      `,
      ],
      scans: [{ code: 6, goto: 'PEKARNA_NAKUP' }],
    },
    PEKARNA_NAKUP: {
      chapter: 'shopping',
      segments: (state) => {
        return [
          `
Uhodli jste. Za pultem čeká pekařka a vy máte ${coinsText(state.coins)}.

Co si koupíte?
      `,
        ];
      },
      choices: [
        {
          goto: 'PEKARNA_CESTA',
          label: 'Chleba za 3 mince',
          nextState: (state) => {
            return { coins: state.coins - 3 };
          },
        },
        {
          goto: 'PEKARNA_CESTA',
          label: 'Chleba a koláče za 8 mincí',
          nextState: (state) => {
            return { coins: state.coins - 8 };
          },
        },
      ],
    },
    PEKARNA_CESTA: {
      scanTitle: 'Jak domů?',
      scanText: 'Naskenujte kód autobusové zastávky nebo parku.',
      segments: (state) => {
        return [
          `
S chlebem v tašce stojíte před pekárnou. Zbývá vám ${coinsText(state.coins)}.

Autobus stojí 2 mince a jste doma hned. Parkem je to zadarmo a déle, ale prý se tam občas najde i mince.
      `,
        ];
      },
      // The bus is a scan only a team with the fare can take; the park pays the finder a coin. One
      // function gives the codes for the state, so the park is always there to go on by.
      scans: (state) => {
        if (state.coins >= 2) {
          return [
            {
              code: 4,
              goto: 'PEKARNA_VARENI',
              nextState: ({ coins }) => {
                return { coins: coins - 2 };
              },
            },
            {
              code: 5,
              goto: 'PEKARNA_VARENI',
              nextState: ({ coins }) => {
                return { coins: coins + 1 };
              },
            },
          ];
        }

        return [
          {
            code: 5,
            goto: 'PEKARNA_VARENI',
            nextState: ({ coins }) => {
              return { coins: coins + 1 };
            },
          },
        ];
      },
    },
    PEKARNA_VARENI: {
      chapter: 'dinner',
      segments: (state) => {
        return [
          `
Jste doma s nákupem z pekárny a ${coinsText(state.coins)} v peněžence.

Co bude k večeři?
      `,
        ];
      },
      choices: (state) => {
        if (state.coins >= 5) {
          return [
            { goto: 'OUTRO', label: 'Topinky s česnekem' },
            {
              goto: 'OUTRO',
              label: 'Doběhnout do večerky pro sýr za 5 mincí',
              nextState: ({ coins }) => {
                return { coins: coins - 5 };
              },
            },
          ];
        }

        return [{ goto: 'OUTRO', label: 'Topinky s česnekem' }];
      },
    },

    // Line 2: the greengrocer.
    ZELINAR: {
      chapter: 'shopping',
      scanTitle: 'Máte to?',
      scanText: 'Naskenujte kód, který vám dal zelinář.',
      segments: [
        `
Bedýnky s bramborami, cibulí a mrkví. Zelinář má plné ruce práce: „Prodám vám, až mi pomůžete. Vyjmenujte pět druhů zeleniny, které tu nemám.“

Domluvte se a řekněte mu je. Za správnou odpověď vám dá kód.
      `,
      ],
      scans: [{ code: 7, goto: 'ZELINAR_NAKUP' }],
    },
    ZELINAR_NAKUP: {
      chapter: 'shopping',
      segments: (state) => {
        return [
          `
Zelinář je spokojený a vy máte ${coinsText(state.coins)}.

Co si koupíte?
      `,
        ];
      },
      choices: [
        {
          goto: 'ZELINAR_CESTA',
          label: 'Brambory a cibuli za 5 mincí',
          nextState: (state) => {
            return { coins: state.coins - 5 };
          },
        },
        {
          goto: 'ZELINAR_CESTA',
          label: 'Plný košík zeleniny za 12 mincí',
          nextState: (state) => {
            return { coins: state.coins - 12 };
          },
        },
      ],
    },
    ZELINAR_CESTA: {
      scanTitle: 'Jak domů?',
      scanText: 'Naskenujte kód autobusové zastávky nebo parku.',
      segments: (state) => {
        return [
          `
Taška je těžká a v peněžence zbývá ${coinsText(state.coins)}.

Autobus stojí 2 mince a jste doma hned. Parkem je to zadarmo a déle, ale prý se tam občas najde i mince.
      `,
        ];
      },
      scans: (state) => {
        if (state.coins >= 2) {
          return [
            {
              code: 4,
              goto: 'ZELINAR_VARENI',
              nextState: ({ coins }) => {
                return { coins: coins - 2 };
              },
            },
            {
              code: 5,
              goto: 'ZELINAR_VARENI',
              nextState: ({ coins }) => {
                return { coins: coins + 1 };
              },
            },
          ];
        }

        return [
          {
            code: 5,
            goto: 'ZELINAR_VARENI',
            nextState: ({ coins }) => {
              return { coins: coins + 1 };
            },
          },
        ];
      },
    },
    ZELINAR_VARENI: {
      chapter: 'dinner',
      segments: (state) => {
        return [
          `
Jste doma, zelenina leží na lince a v peněžence máte ${coinsText(state.coins)}.

Co bude k večeři?
      `,
        ];
      },
      // The soup for the whole floor earns coins: a choice can add to the state, not only take.
      choices: (state) => {
        if (state.coins >= 4) {
          return [
            { goto: 'OUTRO', label: 'Bramboračka' },
            {
              goto: 'OUTRO',
              label: 'Zeleninové kari, koření ještě za 4 mince',
              nextState: ({ coins }) => {
                return { coins: coins - 4 };
              },
            },
            {
              goto: 'OUTRO',
              label: 'Polévka pro celou chodbu, sousedé se složí',
              nextState: ({ coins }) => {
                return { coins: coins + 3 };
              },
            },
          ];
        }

        return [
          { goto: 'OUTRO', label: 'Bramboračka' },
          {
            goto: 'OUTRO',
            label: 'Polévka pro celou chodbu, sousedé se složí',
            nextState: ({ coins }) => {
              return { coins: coins + 3 };
            },
          },
        ];
      },
    },

    // Line 3: the butcher.
    REZNICTVI: {
      chapter: 'shopping',
      scanTitle: 'Uhodli jste?',
      scanText: 'Naskenujte kód, který vám dal řezník.',
      segments: [
        `
Za sklem leží maso a řezník si brousí nůž. „Nejdřív hádanka,“ řekne. „Kolik nohou mají dohromady dvě slepice a jedno prase?“

Spočítejte to a řekněte mu výsledek. Za správnou odpověď vám dá kód.
      `,
      ],
      scans: [{ code: 8, goto: 'REZNICTVI_NAKUP' }],
    },
    REZNICTVI_NAKUP: {
      chapter: 'shopping',
      segments: (state) => {
        return [
          `
Uhodli jste. Řezník odloží nůž a vy máte v peněžence ${coinsText(state.coins)}.

Co si koupíte?
      `,
        ];
      },
      choices: [
        {
          goto: 'REZNICTVI_CESTA',
          label: 'Kuřecí za 10 mincí',
          nextState: (state) => {
            return { coins: state.coins - 10 };
          },
        },
        {
          goto: 'REZNICTVI_CESTA',
          label: 'Hovězí na guláš za 15 mincí',
          nextState: (state) => {
            return { coins: state.coins - 15 };
          },
        },
      ],
    },
    REZNICTVI_CESTA: {
      scanTitle: 'Jak domů?',
      scanText: 'Naskenujte kód autobusové zastávky nebo parku.',
      segments: (state) => {
        return [
          `
Maso je zabalené a v peněžence zbývá ${coinsText(state.coins)}.

Autobus stojí 2 mince a jste doma hned. Parkem je to zadarmo a déle, ale prý se tam občas najde i mince.
      `,
        ];
      },
      scans: (state) => {
        if (state.coins >= 2) {
          return [
            {
              code: 4,
              goto: 'REZNICTVI_VARENI',
              nextState: ({ coins }) => {
                return { coins: coins - 2 };
              },
            },
            {
              code: 5,
              goto: 'REZNICTVI_VARENI',
              nextState: ({ coins }) => {
                return { coins: coins + 1 };
              },
            },
          ];
        }

        return [
          {
            code: 5,
            goto: 'REZNICTVI_VARENI',
            nextState: ({ coins }) => {
              return { coins: coins + 1 };
            },
          },
        ];
      },
    },
    REZNICTVI_VARENI: {
      chapter: 'dinner',
      segments: (state) => {
        return [
          `
Jste doma, maso je v lednici a v peněžence máte ${coinsText(state.coins)}.

Co bude k večeři?
      `,
        ];
      },
      choices: (state) => {
        if (state.coins >= 6) {
          return [
            { goto: 'OUTRO', label: 'Kuře na paprice' },
            {
              goto: 'OUTRO',
              label: 'Guláš a k němu pivo za 6 mincí',
              nextState: ({ coins }) => {
                return { coins: coins - 6 };
              },
            },
          ];
        }

        return [{ goto: 'OUTRO', label: 'Kuře na paprice' }];
      },
    },

    OUTRO: {
      segments: (state, team) => {
        return [
          `
## Dobrou chuť, ${team.name}!

Konec ukázky. V peněžence vám zbylo ${coinsText(state.coins)}.

Tři cesty, tři obchody s úkoly, pár rozhodnutí, pár skenů a jeden stav, který se s nimi měnil.
      `,
        ];
      },
    },
  },
});
