# Pro vývojáře

Jak je aplikace postavená a jak na ní pracovat. Spuštění, testy a nasazení stručně shrnuje také [README](../README.md).

## Přehled

Monorepo s pnpm. TypeScript všude, Effect na serveru, React na klientu.

| Balíček          | Obsah                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| `packages/core`  | Model příběhu (`defineStory`), engine, který ho hraje, graf pro administraci, QR kódy, validace. |
| `packages/story` | Samotný příběh (`story.ts`). Mění se jen s nasazením.                                            |
| `packages/api`   | HTTP API (Effect `HttpApi`), herní logika, úložiště (Postgres přes Neon, nebo paměť).            |
| `apps/web`       | Aplikace pro hráče a administrace (React, TanStack Query a Router, Tailwind, React Flow + ELK).  |

Server nedrží žádný stav mimo databázi a neběží v něm časovač: každá odpověď se spočítá z uložených dat.

## Core

- **`story.ts`:** typy příběhu a `defineStory`. Typy hlídají, že volby vedou do existujících uzlů a skeny používají známé kódy; kapitoly jsou `{ id, name, counts }`.
- **`engine.ts`:** pozice týmu je `{ node, state }`. `renderNode` vrátí segmenty, dostupné volby, jestli uzel čeká na sken a `timeStops` (uzel patří do nepočítané kapitoly). `applyChoice` a `applyScan` vrátí novou pozici nebo chybu.
- **`graph.ts`:** `toGraph` projde příběh od startu a připraví graf pro administraci s náhledy textu a kapitolami.
- **`validate.ts`:** `validateStory` vrátí seznam problémů česky (dosažitelnost, slepé uličky, kódy, kapitoly, stav). Spouští ji `pnpm test:story`.
- **`qr.ts`:** kód má tvar `DRUH-ID-KONTROLA` (`T` přihlášení týmu, `L` herní kód) s HMAC podpisem klíčem `QR_SECRET`.

## API

Endpointy jsou definované v `packages/api/src/api.ts` a typově sdílené s klientem.

- **`/api/player`:** `intro`, `login`, `state`, `choose`, `scan`, `logout`. Hráč se drží cookie `gb_session`. Táhnout může jen telefon, který drží zámek týmu (viz Zámek zařízení). Tah se navíc provede, jen když je tým pořád na očekávané revizi (`expectedRevision`), jinak `RevisionConflict`. To nastane u tahu poslaného znovu po ztracené odpovědi, po zásahu organizátorů nebo po předání zámku.
- **`/api/admin`:** přihlášení heslem (cookie `gb_admin`), graf příběhu, test, přehled (`overview`), časy po kapitolách (`time-breakdown`), spuštění a pozastavení hry, zařízení a blokování, reset a přesun týmů, kódy k tisku.

Logika je v `server/game.ts`, obsluha požadavků v `server/handlers.ts`. `server/vercel.ts` a `server/node.ts` jsou vstupní body pro Vercel a pro dev server.

### Úložiště

`server/store.ts` popisuje rozhraní, `store-postgres.ts` a `store-memory.ts` ho implementují. Jediný zápis na horké cestě je `moveTeam`; je atomický a zapisuje i řádek do `action_log`. Každý tah zvýší počítadlo týmu `revision`; tah ze starší revize se odmítne.

Schéma (`server/schema.ts`) je idempotentní SQL, které se pustí při prvním požadavku každé instance; migrace se nepíší zvlášť. Tabulky: `team`, `action_log`, `session`, `game`, `admin_login`, `device_ban`.

### Zámek zařízení

Za tým hraje vždy jen jedna session (jeden přihlášený telefon). Zámek je ve sloupcích `team.lock_session` a `team.lock_seen_at`. Bere se a obnovuje v `touchSession`, kterou projde každý požadavek hráče, v jednom SQL příkazu s dotykem session, takže nepřidává cestu do databáze:

- Session zámek dostane, když ho nikdo nedrží, když ho drží session, která už neexistuje (odhlášení, blokování, restart), nebo když ho držitel neobnovil déle než `LOCK_LEASE_MS` (2 min).
- Držitel zámek obnovuje nejvýš jednou za `LOCK_RENEW_MS` (20 s). Ptá se po 24–36 s, takže v praxi zapisuje při každém pollu; dvě minuty `LOCK_LEASE_MS` nechávají rezervu na ztracené polly.
- Souběh: druhý `update` počká na první a znovu přečte řádek týmu s čerstvým zámkem. Kontrola, že session držitele existuje, ale čte snímek ze začátku příkazu. Když se tedy dva telefony přihlásí do volného týmu v tutéž chvíli, mohou oba v jedné odpovědi dostat zámek. Hned další požadavek jednoho z nich už zamčený je, takže dva tahy neprojdou.
- Admin endpoint `release-lock` zámek uvolní. Uvolněná session si ho na dobu `LOCK_LEASE_MS` nevezme zpátky (`team.lock_released_session`), jinak by ho skoro vždy chytila znovu, protože se ptá dvakrát častěji než zamčené telefony. Když má tým i jiné zařízení, nevezme si ho ani jiná session téhož zařízení (`lock_released_device`), aby nestačilo se znovu přihlásit. Jediné zařízení týmu se znovu přihlásit může.
- Přepnutí na jiný tým starou session nemaže, jen jí zámek pustí; dělá to `createSession` v téže transakci, ve které založí novou session. Když se odpověď na přihlášení ztratí, telefon tak zůstane přihlášený, kde byl. Restart týmu, vynulování času i nová hra sloupce zámku nulují.
- Přihlášení nese náhodné `attempt` a klient ho při opakování po přechodné chybě posílá stejné. Server pak smaže session prvního pokusu (`session.login_attempt`), jejíž odpověď se ztratila. Jinak by ta session držela zámek proti telefonu, který ji založil.

Session bez zámku dostane pohled se stavem `locked` bez uzlu a tah skončí chybou `DeviceLocked`. Konec hry a pozastavení vidí všechny telefony týmu.

### Čas

`server/team-timeline.ts` počítá z kroků týmu (`listSteps`, jen od posledního návratu na start) časy po kapitolách, mezery mezi nimi, výsledný čas a fázi, ve které tým je. Pravidla popisuje [Měření času hry](game-time.md).

## Web

- `features/player` – obrazovka hráče: postupný text (`story-text`), skener (`qr-scanner`), čekací obrazovka, kapsle „čas stojí“ (`reading-chip`). Pravidla obrazovky hráče jsou v `.claude/rules/player-screen.md` a [Text příběhu na obrazovce hráče](story-text.md).
- `features/admin` – stránky administrace, výpočty výsledků (`results.ts`) a řazení (`team-sort.ts`).
- `features/story` – graf příběhu (React Flow, rozložení ELK, rámečky kapitol).
- `features/speedtest` – veřejná stránka `/speedtest`, která měří rychlost mobilního internetu podle polohy. Každých 10 s stáhne `public/speedtest/sample.bin` (256 kB náhodných bajtů, `Cache-Control: no-store`, v URL pokaždé jiný parametr) a uloží výsledek s GPS do localStorage v telefonu. Na server nic neposílá. Rychlost se počítá jen z přenosu těla odpovědi, odezva (čas do hlaviček) zvlášť; oba časy bere z Resource Timing, aby je neposouvalo zaneprázdněné hlavní vlákno. Odpověď jiné velikosti než 256 kB se počítá jako chyba. Poloha starší než 30 s se nepoužije (vzorek se uloží bez polohy) a stahování, během kterého byla stránka skrytá (zamčený telefon, jiná aplikace), se zahodí; měření pak čeká, až se stránka vrátí. Po 3 hodinách (`MAX_RUN_HOURS`) se měření samo zastaví a nabídne „Měřit dál“, aby telefon zapomenutý na nabíječce nevyčerpal měsíční kvótu přenosu na Vercelu, kterou sdílí se hrou. O polohu se stránka ptá až po klepnutí na „Spustit měření“ a čekání jde zrušit. Displej drží zapnutý přes Wake Lock API a tam, kde chybí nebo ho telefon odmítne (starší iOS), přes smyčku malého ztlumeného videa (`screen-lock.ts`, stejný trik jako NoSleep.js); video smí začít hrát jen z klepnutí, proto se zapíná přímo v obsluze tlačítka. Během měření stopa vyplní obrazovku a sleduje chodce: přiblížení se po krocích oddaluje do poloměru 400 m (starší části trasy pak odejdou z obrazu), dvěma prsty jde přiblížit a „Výchozí pohled“ vrátí automatické přiblížení. S kompasem (`compass.ts`) se stopa otáčí tak, aby nahoře bylo to, kam telefon míří. Úseky mezi body jsou gradient barev rychlosti, úseky s neúspěšným stažením (i bez polohy) jen šedé tečky a skok delší než 60 m se nekreslí. Po ukončení se ukáže celá trasa severem nahoru a data jdou stáhnout jako CSV nebo GeoJSON (`.geojson`), zkopírovat nebo poslat e-mailem.

  Export má v CSV i ve vlastnostech GeoJSON stejné anglické klíče s jednotkou v názvu: `started_at` (ISO čas v UTC), `latitude`, `longitude`, `gps_accuracy_m`, `gps_age_ms`, `result` (`ok`, `timeout`, `network-error`, `http-error`, `offline`), `rating`, `speed_mbps`, `time_to_first_byte_ms`, `download_time_ms`, `size_bytes`, `http_status`, `connection_type` a `connection_estimate` (z `navigator.connection`, jen v Chromiu na Androidu). Co vzorek nemá, je v GeoJSON `null` a v CSV prázdná buňka. `rating` je anglické slovní hodnocení se stejnou barvou jako na mapě (`SPEED_BANDS` v `model.ts`): `🔴 very slow` pod 1 Mb/s, `🟠 slow` 1–5, `🟡 good` 5–20, `🟢 excellent` od 20 a jen `no signal` (bez emoji) u neúspěšného stažení. GeoJSON má navíc `marker-color`, takže geojson.io a podobné nástroje obarví body jako mapa. Stažené CSV začíná znakem BOM, aby ho Excel přečetl jako UTF-8.

- Administrace se načítá až na vyžádání, takže telefony stahují jen část pro hráče. Co hráč potřebuje během hry (skener, dialogy), se naopak stahuje hned: na slabém signálu by líné načtení přišlo právě ve chvíli, kdy je potřeba.

### Pomalý a výpadkový internet

Hráči hrají venku na mobilních datech, takže klient počítá se spojením, které vázne nebo vypadává:

- **Timeouty** (`lib/api.ts`): čtení má 20 s, tah a přihlášení 30 s. Bez limitu by se zaseklé spojení tvářilo jako zamrzlá hra.
- **Opakování** (`lib/retry.ts`): dotaz se po přechodné chybě (bez spojení, bez odpovědi, chyba serveru) zkusí ještě dvakrát, po 1 a 3 s s rozptylem. Odmítnutý požadavek (`InvalidMove`, `NotFound`, …) se neopakuje.
- **Tahy** (`features/player/moves.ts`): tah se po přechodné chybě pošle až třikrát. Každý pokus dostane nejvýš čas, který zbývá do 60 s od klepnutí, takže hráč na tah nečeká déle než asi minutu. Když tah na serveru prošel, ale odpověď se ztratila, opakování skončí `RevisionConflict`. Klient pak načte stav týmu, a pokud se tým posunul, bere ho jako výsledek tahu. Tah se tak neprovede dvakrát a hráč nedostane chybu za tah, který se povedl.
- **Pollování** (`features/player/player-page.tsx`): telefon se ptá po 30 s, zamčený po 60 s, po chybě po 10 s, vždy s rozptylem ±20 %. Víc ne: hra běží na tarifu Vercel Hobby, který počítá volání funkce a čas procesoru.
- **Úsporné odpovědi** (`packages/api/src/wire.ts`): pollované odpovědi (`intro`, `login`, `state`, `choose`, `scan`, `overview`, `time-breakdown`, `devices`) jdou po drátě jako pole místo objektů, výčty jako indexy a časy jako epoch ms; chybějící hodnota je `null`. `api.ts` skládá každé drátové schéma s objektovým přes `Schema.decodeTo`, takže server i klient pracují dál s objekty. Pořadí v `NODE_TYPES`, `PLAYER_STATUSES` (z nich se skládají i schémata v `api.ts`) a `THEMES` v `packages/core` se jen rozšiřuje na konci, telefon se starší verzí by jinak četl špatnou hodnotu. Stav týmu je o pětinu menší, přehled administrace asi o 40 %.
- **ETag** (`server/http-cache.ts`): odpověď na GET má ETag a `Cache-Control: private, no-cache`. Prohlížeč se při dalším dotazu ptá, jestli se odpověď změnila, a když ne, dostane jen hlavičky (304). Poll týmu, který stojí, tak přenese pár set bajtů místo celého uzlu.
- **Cache souborů** (`scripts/build-vercel.ts`): soubory v `/assets` mají v názvu otisk obsahu, telefon si je drží rok. `index.html` se ověřuje při každém otevření, takže po nasazení se vždy otevře nová verze.
- **Nová verze v otevřené záložce** (`lib/version.ts`): API v každé odpovědi posílá hlavičku `x-app-version`. Když je jiná než verze stránky, stránka se načte znovu, až se tým posune nebo se hráč vrátí do hry z jiné aplikace (po odpovědi na dotaz, který se při návratu pošle). Když stránka odpovědi nerozumí, načte se znovu hned. Chybějící soubor v `/assets` (ze starší verze) skončí 404, ne `index.html`. Pozice v textu je v URL. Pro stejnou verzi se stránka znovu načte jen jednou.
- **Chybové stránky** (`router.tsx`): když stránka spadne nebo adresa nikam nevede, ukáže se vlastní obrazovka místo výchozí anglické z TanStack Routeru. Hráč (všechno mimo `/admin`) dostane jednu větu v rámu obrazovky hráče a velké tlačítko: po pádu „Načíst znovu“, na neznámé adrese „Do hry“ (`features/player/player-error.tsx`). V administraci se chyba ukáže v kartě s textem chyby pro vývojáře a tlačítky „Načíst znovu“ a „Na mapu“, které vede na Mapa › Živě (na spadlé stránce Živě jen „Načíst znovu“). Když spadne jen stránka, horní lišta zůstane a karta je pod ní; když spadne celá administrace, karta zabere celou stránku. Lazy část, která po nasazení chybí, TanStack Router nejdřív jednou sám znovu načte, karta se ukáže až při dalším selhání (`features/admin/admin-error.tsx`).

## Vývoj

```sh
pnpm install
pnpm dev          # aplikace s API na http://localhost:5173, data v paměti
pnpm storybook    # komponenty na http://localhost:6006
```

Bez `DATABASE_URL` drží dev server hru v paměti (zmizí s restartem serveru) a používá známé záložní klíče; heslo administrace je pak `admin`. Změnu kódu v `packages/` (soubory `.ts`, `.tsx`, `.js` a podobné) dev server sám znovu načte; jiné soubory tam, třeba koncept z editoru, stránku neobnoví.

## Kontroly

```sh
pnpm typecheck
pnpm lint            # oxlint s typovými pravidly
pnpm format:check    # oxfmt; pnpm format opraví
pnpm test            # vitest; Postgres úložiště běží na vestavěném PGlite
pnpm test:story      # jen kontrola příběhu
pnpm build:vercel    # sestavení pro Vercel
```

CI (`.github/workflows/ci.yml`) pouští totéž u každého pull requestu.

## Nasazení

Aplikace běží na Vercelu, databáze je Neon (Postgres). Potřebné proměnné prostředí (`DATABASE_URL`, `ADMIN_PASSWORD`, `QR_SECRET`, `SESSION_SECRET`) a práce s větvemi databáze jsou popsané v README. Změna `QR_SECRET` zneplatní všechny vytištěné kódy.

## Pravidla projektu

- Kód, komentáře, commity a pull requesty anglicky; texty pro hráče a organizátory a dokumentace česky (`CLAUDE.md`).
- Větve, commity a pull requesty podle `.claude/rules/git.md`.
- Neměnné typy a čitelné názvy podle `.claude/rules/typescript.md`.
- Text příběhu podle `.claude/rules/story-text.md`.
