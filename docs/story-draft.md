# Koncept příběhu z editoru

Editor v administraci slouží k rychlému psaní příběhu. Autor v něm napíše uzly, rozdělí jejich text na segmenty, vytáhne z uzlu volby a pojmenuje je. Výsledkem je **koncept**: jeden JSON soubor s textem a tvarem příběhu, bez jeho logiky. Hra koncept nečte. Do skriptu `packages/story/src/story.ts` se převádí ručně nebo přes LLM, podle tohoto dokumentu.

Slova jako uzel, segment a akce jsou ve [slovníčku](story-glossary.md), skript popisuje [psaní příběhu](story-authoring.md).

## Editor

Editor je v administraci pod „Editor“, při `pnpm dev` i v nasazené administraci. Koncept je soubor JSON na disku autora a editor do něj ukládá průběžně, půl sekundy po každé změně. Umí to jen prohlížeče na Chromiu (Chrome, Edge, Arc a podobné); v Safari a Firefoxu editor řekne, že potřebuje Chrome.

- **Soubor:** bez otevřeného souboru editor nabídne **Nový koncept…** (vyberete, kam a pod jakým jménem soubor uložit; začne jedním prázdným uzlem), **Otevřít koncept…** (existující soubor) a **Vložit diagram Mermaid…**. Nabídka **Soubor** v plovoucí liště vlevo nahoře na plátně umí totéž; vedle ní je počet uzlů, jméno otevřeného souboru a stav ukládání.
  - **Otevřený JSON** editor otevře a píše rovnou do něj. Prohlížeč se hned při otevření zeptá, jestli do souboru smí zapisovat; když se nezeptá nebo zápis nepovolíte, první zápis selže a pruh nabídne **Povolit zápis**.
  - **Uložit jako novou verzi…** uloží současný koncept do nového souboru vedle, pod dalším číslem (`pribeh.json` → `pribeh-2.json`), a dál se píše do něj; starý soubor zůstane, jak byl. Jde vždy, i když se do starého souboru nedaří zapisovat.
  - **Jiný soubor:** než se otevře jiný soubor, editor zapíše, co ještě nezapsal; když soubor mezitím změnil jiný program, jiný soubor neotevře a ukáže pruh, ve kterém se rozhodnete.
  - **Poslední soubor:** editor si ho pamatuje a příště ho otevře sám, nebo nabídne **Pokračovat v ‹jméno›**, když prohlížeč chce znovu povolit přístup; když soubor nejde přečíst (přesunutý, smazaný, rozbitý), nabídne pokračování taky a řekne proč. Přiblížení a polohu grafu si prohlížeč pamatuje pro každý soubor zvlášť.
  - **Odchod:** při zavření stránky s neuloženou změnou se prohlížeč zeptá. Při přechodu na jinou stránku administrace editor změnu nejdřív zapíše, a když to nejde (soubor mezitím změnil jiný program, ukládání čeká na vaše rozhodnutí nebo selhalo), zeptá se, jestli ji zahodit.
- **Mermaid:** editor umí vývojový diagram Mermaid (`flowchart` nebo `graph`; obal ` ```mermaid ` nevadí).
  - **Otevřený diagram** (`.mmd` nebo `.mermaid`, přes **Otevřít koncept…**) se nepřepisuje: dialog řekne, kolik uzlů a voleb v diagramu našel a které řádky vynechá, a tlačítko **Uložit jako ‹jméno›.json…** nabídne nový soubor vedle diagramu (`pribeh.mmd` → `pribeh.json`). Dál se píše do něj.
  - **Vložený text**, třeba odpověď LLM: **Vložit diagram Mermaid…** otevře pole, pod kterým editor rovnou píše, kolik uzlů a voleb v textu našel nebo proč z něj koncept nebude. V nabídce **Soubor** vložený diagram přepíše koncept v otevřeném souboru: dialog upozorní, který soubor a kolik uzlů přepíše, a teprve tlačítko **Přepsat koncept** ho přepíše, jako jeden krok, který Zpět vrátí. Na úvodní obrazovce, kde žádný soubor otevřený není, tlačítko **Uložit jako story-draft.json…** nabídne nový soubor.
  - **Převod:** uzly diagramu jsou uzly konceptu a jejich text shrnutí, šipky jsou volby a text na šipce text volby; šipka bez textu je volba bez textu, stejně jako „Další“. Začátek je uzel, do kterého vede `_start` z exportu, jinak první uzel, do kterého nevede žádná šipka. Diagram z exportu „Mermaid: celý obsah“ vrátí i poznámky a segmenty; témata segmentů, velikosti karet a časy změn diagram nenese.
  - **Id** ve tvaru konceptu (malá písmena bez diakritiky, číslice a `_`) zůstane, číselné id dostane před sebe `uzel_` a jiné id (třeba `A` nebo `Pekárna` z ručně psaného diagramu) se odvodí ze shrnutí, jako v editoru.
  - **Vynechá se:** podgrafy i šipky z nich a do nich, styly a třídy; neviditelná šipka `~~~` jen rozmísťuje uzly, volbou není.
- **Selhání zápisu:** když se do souboru nepodaří zapsat (soubor někdo smazal nebo přesunul, prohlížeč odebral přístup), ukáže se nad plátnem červený pruh s důvodem a tlačítkem **Uložit jako novou verzi…**, kterým koncept zachráníte do nového souboru. Editor zápis každou sekundu zkouší znovu; když projde, nebo když Zpět vrátí koncept do stavu v souboru, pruh zmizí. Dokud zápis neprojde, **Nový koncept…** ani **Otevřít koncept…** jiný soubor neotevřou, aby se neuložená změna neztratila.
- **Změny zvenku:** když soubor mezitím upraví jiný program (třeba LLM), editor to pozná do sekundy a koncept ze souboru načte; v liště se ukáže „Načteno ze souboru“ a Zpět vrátí stav před změnou. Když v editoru zrovna čeká neuložená změna, ukládání se zastaví a žlutý pruh nabídne **Načíst ze souboru** (neuloženou změnu zahodí) nebo **Přepsat mým konceptem**. Když soubor nemá tvar konceptu (jiný program ho právě zapisuje, nebo je v něm chyba), editor ho nepřepíše a počká; pruh nabídne jen přepsání, které soubor zapíše vždy, i když se koncept v editoru nezměnil.

- **Graf** se rozkládá sám, shora dolů. Při oddálení je na kartách vidět jen shrnutí, větším písmem; karta, která se řídí textem, je vždy tak vysoká, aby se do ní shrnutí z dálky vešlo celé. Tečky voleb, kolečka pro tažení, popisky šipek a náhled nového uzlu mají na obrazovce stejnou velikost při každém přiblížení, stejně jako tloušťka čar. Každý uzel bez voleb je konec a má pod sebou vlastní kroužek konce; konců může být víc. Pod kroužkem je, kolik uzlů vede od začátku do tohoto konce (nejkratší a nejdelší cesta, každý uzel na cestě nejvýš jednou), a o kolik znaků textu segmentů je cesta sem delší nebo kratší než průměrná cesta do všech konců, např. „+35“ nebo „−1,2 k“.
- **Psaní** je jen v detailu: id, shrnutí, poznámka, segmenty s tématy i texty voleb. Karta na plátně ukazuje id, shrnutí, poznámku a segmenty, volby ne; mění se na ní jen velikost karty. **Klik** na uzel ho vybere a vycentruje, **dvojklik** ho otevře v detailu. Když karta vyroste, graf se hned přeskládá, aby nic nezakrývala, a pohled ji při tom drží na místě. Při oddálení je karta jen shrnutím.
- **Výběr:** klik vybere jeden uzel nebo jednu šipku. Se Shiftem klik uzel nebo šipku do výběru přidá, nebo z něj odebere; vybrat jde uzly i šipky najednou.
- **Segmenty** se v detailu píší jako jeden text: řádek `===` (s tématem `=== red`) a Enter je oddělí, `/` na začátku řádku nabídne příkazy (nový segment, téma). Poznámka k segmentu se píše v popoveru tlačítka s ikonou poznámky na jeho oddělovači; u segmentu s poznámkou je tlačítko vidět vždy, jinak až po najetí myší. U prvního segmentu je tlačítko na čáře pod shrnutím. Řádek začínající `//` je obyčejný text. Segmenty odděluje čára s volbou tématu vpravo; u výchozího tématu je místo volby jen malá tečka a volba se ukáže, až když na čáru najedete myší. Čára nad prvním segmentem je v detailu zároveň čárou pod shrnutím: volba tématu prvního segmentu je na ní vpravo a text začíná hned pod ní. Na kartě je mezi segmenty jen čára.
- **Velikost karty** se mění tažením za kterýkoli okraj nebo roh; v levém horním a pravém dolním rohu má přednost kolečko pro tažení šipky a kde do karty vede šipka, chytí se šipka. Tažením za levý nebo horní okraj karta roste doprava nebo dolů, levý horní roh zůstává na místě; po puštění graf karty přeskládá; uloží se do konceptu jako `size`. Dvojklik na úchyt vrátí rozměry, které úchyt mění, zpět podle obsahu. Tlačítko „Reset velikosti karet“ v liště to udělá se všemi kartami najednou.
- **Mazání:** ⌘⌫ nebo Delete smaže všechno vybrané, uzly i šipky. Vybraná šipka se zbarví barvou textu a zesílí, vybraný uzel má kolem sebe tenkou žlutou linku; smazáním šipky se smaže volba. Mazání se nejdřív zeptá v dialogu s tlačítkem „Smazat“ v popředí, takže Enter potvrdí a Esc zruší. Uzel, do kterého pak nic nevede, zůstane viset bez šipky; je to problém, ale editor ho unese. V detailu má uzel tlačítko „Smazat uzel“ dole v panelu a každá volba koš; oba se nejdřív zeptají.
- **Začátek** je tečka nad grafem. Její šipku jde táhnout na uzel, kde příběh začíná, nebo do prázdna, kde vznikne nový uzel; když šipka nikam nevede, nový uzel vznikne i kliknutím na tečku (tak se začíná prázdný koncept, který to i napíše nahoře na plátně), a jako každou šipku ji jde vybrat a smazat. Správně je šipka jedna; žádná nebo víc jsou problém, ale editor je unese.
- **Problémy:** když koncept nějaké má, výrazné červené tlačítko v liště nahoře říká kolik a klik na něj ukáže první uzel s problémem. Koncept v pořádku nic neukazuje. Problém je, když má uzel víc voleb se stejným textem (v detailu má tlačítko volby červený rámeček), když volba vede na id, které v konceptu není (nejspíš po ruční úpravě souboru), když do uzlu nic nevede a není to začátek, když začátek vede do víc uzlů, když příběh začátek nemá, nebo když je id uzlu jen číslo (skript příběhu číselný název nepřijme). Karta uzlu s problémem má v záhlaví (a z dálky u shrnutí) jen červenou ikonu varování; po najetí ukazatelem tooltip řekne, co je špatně a jak to spravit.
- **Barvy:** id uzlu je barevný štítek; barvy se střídají po devíti podle pořadí uzlů. Tečka volby má barvu uzlu, do kterého volba vede.
- **Volby** karta nevypisuje: jsou to očíslované barevné tečky na spodní hraně, ze kterých vycházejí šipky s textem volby; šipka volby bez textu popisek nemá. Číslo je pořadí volby, barva patří uzlu, kam volba vede. Volby do stejného uzlu jsou vedle sebe v jedné pilulce. Pořadí voleb se mění v detailu přetažením; tečky na hraně ho nedodržují, leží v pořadí, ve kterém leží jejich cílové uzly, aby šipky byly krátké a co nejméně se křížily. Novou šipku jde táhnout jen z malých plných koleček s tečkou v rozích karty (při najetí na kartu); chytit se dají i kousek kolem. Kolečko v pravém dolním rohu přidá volbu tohoto uzlu: kliknutím do nového uzlu, tažením do uzlu, na který ji pustíte, tažením do prázdna do nového uzlu. S podrženým Altem jde šipku táhnout z kterékoli části karty, jako z kolečka v pravém dolním rohu; nad kartami je pak kurzor ve tvaru kříže. Když táhnete šipku z uzlu, který je koncem, jeho kroužek konce i šipka k němu během tažení zmizí a po zrušení tažení se vrátí. Kolečko v levém horním rohu přidá volbu opačným směrem, do tohoto uzlu: kliknutím z nového uzlu, tažením z uzlu, na který ji pustíte. Při tažení z kolečka mimo kartu je šipka modrá a její konec ukazuje modrý čárkovaný čtverec „Nový uzel“ s ikonou plus: puštěním tam vznikne nový uzel. Do uzlu, ze kterého vychází, volba vést nemůže. Esc nebo pravé tlačítko myši tažení zruší; připomíná to štítek pod ukazatelem.
- **Id** nového uzlu je nejdřív jeho pořadí v příběhu (`uzel_5` pro pátý uzel). V detailu se pak odvozuje ze shrnutí, dokud pole shrnutí poprvé neopustíte; když shrnutí zase smažete, vrátí se k číslu. Pak už se mění jen ručně v poli id v hlavičce detailu. Volby, které do uzlu vedou, se přejmenují s ním.
- **Zpět a Znovu** jsou v liště nahoře, nebo ⌘Z a ⇧⌘Z mimo textová pole. V textu platí jeho vlastní Zpět.
- **Lišta nástrojů** vpravo nahoře na plátně: přepínač **Rozestupy** (malé, větší, největší) a přepínač **Šipky** (kolmo po trase, nebo plynulé Bézierovy křivky z tečky rovnou do cílové karty, s popiskem uprostřed) se rozbalí kliknutím. Obě volby i přiblížení a poloha grafu se pamatují v prohlížeči, ne v konceptu. Nabídka **Export** stáhne koncept jako soubor: diagram Mermaid jen se shrnutím uzlů (`story-draft.mmd`), diagram Mermaid s celým obsahem uzlů, tedy shrnutím, poznámkou a textem segmentů (`story-draft-full.mmd`), nebo koncept ve stejném tvaru, v jakém ho editor ukládá (pod jménem otevřeného souboru), s časem poslední změny u každého uzlu.
- **Detail** uzlu otevře dvojklik na kartu, nebo Enter či mezerník na vybraném uzlu, jako velký dialog nad grafem bez záhlaví; zavře ho křížek vpravo nahoře nebo Esc. Vlevo je panel: **id** uzlu jako štítek s tužkou, po kliknutí pole s potvrzením (Enter potvrdí, Esc vrátí); **odkud** se do uzlu přijde (štítky jsou šedé, dokud na sekci nenajedete myší); **kam** vede, jedna volba na řádek s textem a štítkem cílového uzlu, jen ke čtení (klik na řádek cílový uzel otevře), pořadí se mění přetažením za úchyt vlevo a koš volbu smaže; tlačítko **Přidat volbu** přidá volbu do nového uzlu, nebo do vybraného existujícího uzlu (v nabídce nejsou uzly, které do tohoto uzlu vedou); detail zůstane na otevřeném uzlu a kurzor skočí do textu nové volby; **poznámka** pro převod; kdy byl uzel **naposledy upraven**; a dole **Smazat uzel**. Sekce panelu oddělují čáry přes celou jeho šířku. Zbytek je jedna velká plocha na psaní: nahoře shrnutí (s popiskem, bez podkladu, zarovnané s textem, na jeden řádek, aby čára pod ním navazovala na čáru v panelu) pod ním text segmentů s tématy (prázdný segment ukáže tři tečky). Markdown se v textu ukazuje tak, jak ho uvidí hráč: nadpisy tří velikostí, citace s čarou, odrážky jako tečky, tučné písmo, kurzíva a kód; značky jako `**`, `#` nebo `>` jsou vidět, jen když je u nich kurzor (u nadpisu a citace na stejném řádku, u tučného písma a kurzívy uvnitř). Jak hráč text skládá, editor ale neukazuje ve všem: nový odstavec dělá až prázdný řádek, jeden konec řádku hráč spojí do jednoho odstavce; nadpis se píše jen přes `#`, protože řádek `---` pod textem udělá u hráče nadpis a samotný `---` nebo řádek odsazený o čtyři mezery hráč vůbec neukáže; u odkazu hráč ukáže jen jeho text. ⌘B udělá z výběru tučné písmo a ⌘I kurzívu, nebo je zase zruší; bez výběru vloží značky a kurzor dá mezi ně. Na kartách na plátně jsou značky skryté vždy. Text zůstává markdown. Shrnutí nahoře a volby dole zůstávají na místě, posouvá se jen text mezi nimi. Pod textem, za čárou, jsou **volby pro hráče**: tlačítka, jak je uvidí hráč, do kterých se píše text voleb. Prázdná volba ukazuje bledé „Další“. Kulaté tlačítko se šipkou na konci každého tlačítka otevře cílový uzel. Tlačítko s textem, který má i jiná volba, má červený rámeček. Klik na souseda ho otevře; ⌘[ a ⌘] vedou zpět a vpřed po cestě, kterou jste prošli. Když jste do uzlu přišli z jiného uzlu, je vlevo vedle shrnutí kulaté tlačítko se šipkou **Zpět** (naproti křížku), které vrátí na předchozí uzel.

## Tvar konceptu

Typy jsou v `apps/web/src/features/editor/draft.ts`, ukázka v `sample-draft.ts` vedle něj.

```json
{
  "version": 1,
  "starts": ["nakup_v_pekarne"],
  "nodes": [
    {
      "id": "nakup_v_pekarne",
      "summary": "Nákup v pekárně",
      "note": "Chleba stojí 3 mince, chleba a koláče 8.",
      "segments": [
        { "text": "Uhodli jste. Za pultem čeká pekařka." },
        { "theme": "red", "text": "Co si koupíte?", "note": "Vypsat počet mincí." }
      ],
      "choices": [
        { "label": "Chleba za 3 mince", "to": "cesta_domu" },
        { "label": "Chleba a koláče za 8 mincí", "to": "cesta_domu" }
      ]
    }
  ]
}
```

Uzel (`nodes[]`) má tyto části:

- `id`: klíč uzlu. Editor ho odvodí ze shrnutí: bez diakritiky, malými písmeny, slova spojená podtržítkem, nejvýš 24 znaků celými slovy. Při kolizi přidá číslo (`pekarna_2`). Nový uzel bez shrnutí má id podle svého pořadí (`uzel_5`). Samotné číslo id nikdy není, ze shrnutí „42“ vznikne `uzel_42`: skript příběhu číselné názvy uzlů nepřijme. Po prvním opuštění pole shrnutí se id už samo nemění a dá se jen přepsat ručně.
- `summary`: jedna věta o tom, co se v uzlu děje. Při odzoomovaném grafu je to jediný vidět text.
- `note`: všechno, pro co editor nemá pole. Patří sem podmínky, změny stavu, kapitola a to, že se jde dál QR kódem místo tlačítek.
- `segments`: aspoň jeden segment, každý s `text` (markdown), volitelným `theme` (bez něj výchozí vzhled) a volitelnou `note` pro autora.
- `choices`: volby v pořadí tlačítek. `label` je text tlačítka, prázdný znamená šipku „Další“. `to` je `id` cílového uzlu.
- `size`: velikost karty nastavená v editoru (`width`, `height`), jen pro editor; do skriptu se nepřevádí.
- `updatedAt`: datum a čas poslední změny uzlu v UTC (ISO 8601): jeho textu, poznámky, id nebo voleb, ne velikosti karty. Editor ho zapisuje při každé změně uzlu; do skriptu se nepřevádí.

Začátek si koncept pamatuje v `starts`: id uzlů, kam vede šipka začátku. Správně je v něm jedno id. Koncept bez `starts` (z doby, kdy ho editor neměl) začíná prvním uzlem v pořadí `nodes`, do kterého nevede žádná volba z jiného uzlu, a editor ho při načtení do `starts` zapíše. Uzel, do kterého nic nevede a není začátek, visí ve vzduchu; editor ho ukazuje jako problém a do délky cest ho nepočítá. Konec si koncept nepamatuje: uzel bez voleb je konec.

## Převod do skriptu

1. **Uzly:** každý uzel konceptu je jeden uzel v `nodes`. Klíč je `id` velkými písmeny (`NAKUP_V_PEKARNE`) a reference v `goto` se převedou stejně.
2. **Segmenty:** segment bez tématu je řetězec, segment s tématem `{ theme, content }`. `note` segmentu se do skriptu nepíše, jen říká, co v textu doplnit, třeba hodnotu ze stavu. Pak se `segments` píšou funkcí stavu.
3. **Volby:** každá volba je `{ label, goto }`, volba s prázdným `label` je `{ goto }` bez `label`.
4. **QR kódy:** když poznámka uzlu říká, že se jde dál kódem, stávají se z voleb `scans`. Čísla kódů a jejich názvy jsou v poznámce a patří do `codes` příběhu. Uzel pak nemá `choices` a `label` voleb poslouží jen pro orientaci (text skeneru je ve `scanTitle` a `scanText`).
5. **Logika z poznámek:**
   - změna stavu je `nextState`;
   - volba dostupná jen za podmínky znamená, že se `choices` nebo `scans` zapíšou jednou funkcí stavu, která vrátí vždy aspoň jednu možnost;
   - kapitola je `chapter`.
6. **Začátek a konec:** začátek dostane `initialState` (ze své poznámky). Příběh má jeden konec, `outroNode`. Když jich koncept má víc, buď se sloučí, nebo všechny vedou do společného konce.
7. **Úvod:** `introNode`, tedy co vidí kdokoli před naskenováním kódu týmu, koncept nezná. Když ho poznámka nezmiňuje, zůstane úvod ze skriptu.

Po převodu musí projít `pnpm typecheck` a `pnpm test:story`. Validace příběhu najde volby do neexistujících uzlů, nedosažitelné uzly a nepoužité kódy.
