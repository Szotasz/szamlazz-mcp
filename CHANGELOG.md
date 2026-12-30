# Változások

## Kiadatlan

- **Node.js 22.12 a minimum** (`engines.node: >=22.12`; az MCP SDK `@hono/node-server` függősége ennél régebbin nem fut); támogatott és tesztelt LTS-verziók: 22, 24, 26. A típusellenőrzés a minimum, a Node 22 API-ja szerint fut (`@types/node` 22). A fejlesztői verzió (`.nvmrc`) és a Docker image (`node:26-alpine`, `npm ci --omit=dev`) Node 26.
- Frissített függőségek: `@modelcontextprotocol/sdk` 1.32, `fast-xml-parser` 5.12, `zod` 4.6; az `npm audit` 0 sebezhetőséget jelez.
- Új tesztek: konfiguráció és cégkezelés (ideiglenes home könyvtárban), az összes tool élő API-hívás nélkül, az XML-kérések escape-elése és alapértékei, valamint a lefordított szerver indítása stdio-n. `npm run test:coverage` lefedettségi riportot ad.
- GitHub Actions: `npm test` Linuxon, macOS-en és Windows-on, Node 22, 24 és 26 LTS-sel.

## 2.0.0

A főverzió azért lép, mert két változás a meglévő hívókat érinti (lásd lent). A javítások a [#3](https://github.com/Szotasz/szamlazz-mcp/pull/3) és az [#5](https://github.com/Szotasz/szamlazz-mcp/pull/5) PR-ből jönnek, az [#2](https://github.com/Szotasz/szamlazz-mcp/issues/2) és a [#4](https://github.com/Szotasz/szamlazz-mcp/issues/4) bejelentés alapján.

### Viselkedés-változások a hívóknak

- **`register_payment`: az `additiv` alapértéke `true` lett** (korábban `false`). Az új alapértékkel a korábbi jóváírások megmaradnak, az új jóváírás hozzájuk adódik. Ezért **egy megismételt hívás duplán rögzíti ugyanazt a fizetést**: ha egy hívás eredménye bizonytalan (például időtúllépés), ellenőrizd a számlát, mielőtt újra hívod. Aki a korábbi jóváírásokat le akarja cserélni, annak kifejezetten `additiv: false`-t kell adnia.
- **`create_invoice`: a vevő címe kötelező.** A `vevoIrsz`, `vevoTelepules` és `vevoCim` nem hiányozhat és nem lehet üres (a Számla Agent `xmlszamla.xsd` sémája is kötelezőnek írja). A cím nélküli hívást már az eszköz sémája elutasítja, nem csak az API.
- **`create_invoice`: a `vevoAdpipoalany` csak a dokumentált értékeket fogadja el** (7, 6, 1, 0, -1). Más szám (például 2, 5 vagy -2) eddig a NAV-nak menő számlaadatba került; most az eszköz sémája elutasítja, még a kiállítás előtt. A mező továbbra is elhagyható.

### Egyéb, a hívót is érintő változások

- **`vevoAdpipoalany`**: a paraméter neve és az elfogadott értékek változatlanok, a leírás viszont most a dokumentált jelentést adja: 7 = EU-n kívüli vállalkozás, 6 = EU-s vállalkozás, 1 = magyar adószámmal rendelkezik, 0 = nem ismert, van-e adószáma, -1 = nincs adószáma. A korábbi leírás alapján egy belföldi céges vevő 7-es értékkel mehetett ki; a korábban kiállított számlákat ez a verzió nem érinti.
- **`kulcstartojelszo`**: kikerült a `create_invoice` és a `reverse_invoice` paraméterei közül (egyik séma sem ismeri). Aki még átadja, nem kap hibát: az érték nem kerül a kérésbe.
- **Új, opcionális paraméterek**: `vevoAdoszamEU` (az EU-s adószám, ami nem az `adoszam` mezőbe való) és `vevoOrszag` a `create_invoice`-ban; `emailReplyto`, `emailTargy`, `emailSzoveg` a `send_receipt`-ben.

### Javítások

- A nyugta-PDF (`get_receipt`, `create_receipt`, `reverse_receipt`) a válasz `<nyugtaPdf>` eleméből is kiolvasható.
- `send_receipt`: az e-mail blokk neve `<emailKuldes>`.
- A vevő adóalany-adata `<adoalany>` elemként megy (korábban hibás elemnévvel, amit az API elutasított).
- `get_invoice_data`: a válasz formátumát (XML, PDF, szöveg) a válasz tartalma dönti el, nem a Content-Type; üres válasz hibát ad sikeres, üres adat helyett.
- Hibakód és hibaüzenet a válasz törzséből is (`hibakod`, `hibauzenet`), ha a válasz nem sikeres.
- A csak számjegyből álló mezők (irányítószám, telefonszám, rendelésszám, bankszámlaszám) megtartják a vezető nullát.

### Ismert korlát

Csak a számla-séma (`xmlszamla.xsd`) bájtpontos letöltés ellen ellenőrzött. A nyugta-változások a bejelentő `xmllint`-kimenetére és a dokumentáció összefoglalójára épülnek; élő Számlázz.hu-hívás a tesztekben nincs.
