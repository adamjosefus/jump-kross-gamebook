# Pro organizátory

Jak připravit a řídit hru v administraci. Administrace je na adrese `/admin` a chrání ji heslo organizátorů. Obsah příběhu (texty, volby, QR kódy, kapitoly) se v administraci nemění; mění ho autor příběhu a projeví se s novým nasazením aplikace (viz [Pro autora příběhu](story-authoring.md)).

## Stránky administrace

Vlevo v liště jsou sekce pro řízení hry, vpravo nástroje na její přípravu. Sekce Mapa a Hra mají podsekce: přepínač mezi nimi je v plovoucím panelu nahoře uprostřed, u Mapy nad grafem (na telefonu dole), u Hry nad stránkou, která pod ním roluje. Na Živě je vlevo nahoře počet uzlů a chyby v grafu příběhu, pokud nějaké jsou.

| Stránka                      | K čemu slouží                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| **Mapa › Živě**              | Graf příběhu s týmy na jejich uzlech, panel „Klany“, panel „Poslední akce“, zásahy do hry.  |
| **Mapa › Test**              | Projití příběhu tak, jak ho vidí tým, bez ukládání a bez vlivu na hru. Jen když hra neběží. |
| **Hra › Přehled**            | Spuštění, pozastavení a smazání hry, časy týmů po kapitolách, seznam týmů a kódů v příběhu. |
| **Hra › Připojená zařízení** | Telefony přihlášené k týmům; který za tým hraje, uvolnění zámku, odhlášení a blokování.     |
| **Lokální editor** (vpravo)  | Psaní konceptu příběhu do souboru na disku (viz [Koncept příběhu](story-draft.md)).         |
| **QR kódy** (vpravo)         | Kódy k tisku: vstupní kód každého týmu a herní kódy příběhu.                                |

Test jde spustit, jen když hra neběží: před spuštěním, po smazání, nebo když je hra pozastavená. Za běhu je jeho záložka vypnutá.

Na telefonu se plovoucí panely stránky Živě otevírají jako samostatné podstránky.

Graf na stránkách Živě a Test má vpravo nahoře lištu se dvěma skupinami ikon: **Rozestupy** (jak daleko od sebe jsou uzly) a **Šipky** (kolmo po trase, nebo plynulé křivky). Vybraná hodnota je podsvícená, název se ukáže po najetí myší. Obě volby si pamatuje prohlížeč. Na telefonu stránka Test lištu nemá, celou šířku zabírá náhled telefonu.

## Před hrou

1. **Projděte příběh** na stránce Test. Začíná úvodem a přihlášením; QR kódy můžete naskenovat, napsat, nebo sken přeskočit z lišty. Postup je v adrese stránky, takže po obnovení pokračujete tam, kde jste byli.
2. **Vytiskněte QR kódy** na stránce QR kódy. Vstupní kód týmu (karta „Vstup do hry“) dostane každý tým; herní kódy rozmístěte podle jejich názvů, název říká, kam kód patří. Kód jde vyhledat podle názvu i textu kódu a přes tlačítko u karty exportovat jako SVG (s volbou podoby a okraje).
3. **Spusťte hru** na stránce Hra tlačítkem „Spustit hru“. Dokud hra neběží, týmy se nepřihlásí a na telefonu vidí, že hra ještě nezačala.

Vytištěné kódy jsou podepsané tajným klíčem aplikace. Dokud se klíč nezmění, platí i po úpravách příběhu.

## Během hry

- **Panel „Klany“** na stránce Živě ukazuje u každého klanu, kde v příběhu je, jeho stav, počet aktivních zařízení a kdy naposledy hrál. Štítek říká, v jaké kapitole tým je (nebo „Mezi kapitolami“) a jak dlouho; pod ním je celkový čas a výsledek. Klany jde řadit podle pořadí, názvu, výsledného a celkového času nebo hodnoty stavu.
- **Panel „Poslední akce“** ukazuje posledních 50 akcí všech týmů: volby, skeny (s názvem kódu), restarty a zásahy organizátorů.
- **Graf** ukazuje týmy jako barevná kolečka na uzlech, kde stojí, a kolikrát klany do uzlu dorazily.
- **Pozastavení:** „Pozastavit“ na stránce Hra zastaví hru všem týmům najednou; telefony ukážou čekací obrazovku, až se znovu zeptají serveru, nejpozději asi do 40 sekund. Po pokračování týmy navážou tam, kde skončily. Čas jim během pauzy běží dál.

### Zásahy do hry

Tlačítko s tužkou u klanu otevře dialog **Zásah do živé hry**:

- **Přesun a úprava stavu:** tým lze přesunout na jiný uzel a změnit mu stav. Hrající telefon týmu ji ukáže při svém dalším dotazu na server (asi do 40 sekund) a nejde vrátit, proto je potřeba opsat název týmu. Když se tým mezitím posunul, dialog na to upozorní.
- **Restartovat hru:** pošle tým na start a vynuluje mu čas i postup.
- **Vynulovat čas:** vynuluje jen čas, postup zůstane. U týmu v cíli to nejde.

Po restartu i vynulování se telefony týmu odhlásí a čas se rozběhne, až tým znovu naskenuje svůj kód.

### Zařízení

Stránka Hra › Připojená zařízení ukazuje telefony přihlášené k týmům (aktivní je ten, který se ozval v posledních dvou minutách). Zařízení jde **odhlásit**, **uvolnit mu zámek** (viz níže), nebo **zablokovat**; zablokované se nepřihlásí k žádnému týmu, dokud ho neodblokujete. Přihlášení samo vyprší po dvou dnech.

Za tým hraje vždy jen jeden telefon; má u sebe štítek **hraje**. Ostatní telefony týmu čekají a jednou za minutu se zeptají, jestli je zámek volný. Zámek se uvolní sám, když se hrající telefon 2 minuty neozve, nebo když se odhlásí či přepne na jiný tým. Když tým potřebuje hrát na jiném telefonu hned, **uvolněte zámek** tlačítkem se zámkem u hrajícího zařízení (na telefonu v menu se třemi tečkami). Uvolněný telefon si hru 2 minuty nevezme zpátky, ani když se znovu přihlásí, převezme ji jiný telefon týmu, ten, který se ozve jako první, asi do minuty a čtvrt. Má-li tým jen jeden telefon, zámek mu neuvolňujte: 2 minuty by čekal, dokud by znovu nenaskenoval kód týmu.

Telefon, který se omylem přihlásil k cizímu týmu, který už hraje jinde, ukáže zamčenou obrazovku s tlačítkem **Přihlásit jiný tým**: stačí naskenovat kód svého týmu. Když to nejde, odhlaste ho na stránce Hra › Připojená zařízení.

## Čas a výsledky

Čas týmu běží od jeho prvního přihlášení po spuštění hry do příchodu do cíle. Měří se po kapitolách příběhu a mezi nimi; kapitoly, které se nepočítají (třeba úvod), se z **výsledného času** odečtou. Podrobně v [Měření času hry](game-time.md).

- **Karta Časy** na stránce Hra › Přehled ukazuje pro každý tým výsledek, celkový čas a čas každé kapitoly a mezery. Nejrychlejší a nejpomalejší tým v cíli je zvýrazněný.
- **Kopírovat výsledky** (panel „Klany“) zkopíruje výsledky jako CSV (pro Excel, oddělené středníkem) nebo JSON, s časy po kapitolách a hodnotami stavu.

## Po hře a nová hra

„Smazat postup“ na stránce Hra pošle všechny týmy na start, vynuluje jim čas, odhlásí telefony a hru zastaví. Před další hrou ji znovu spusťte. Předtím si zkopírujte výsledky, smazáním se ztratí.
