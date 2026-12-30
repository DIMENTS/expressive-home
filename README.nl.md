# Expressive Home

*[English](README.md)*

Een dashboard voor Homey Pro waarin het ontwerp voorop staat, in de stijl van Material 3 Expressive. Je krijgt meteen een samengesteld dashboard van je eigen apparaten, en richt het daarna in zoals je wilt. Het werkt op een laptop, een tablet aan de muur en een telefoon, ook zonder internet.

Het staat in de [Homey App Store](https://homey.app/a/app.expressive.home/); zelf bouwen en installeren kan ook, hieronder staat hoe.

![Het dashboard op een breed scherm](docs/images/dashboard.png)

| Telefoon | Kamers, in het donker | Rustbeeld van een wandtablet |
|---|---|---|
| ![Het dashboard op een telefoon](docs/images/phone.png) | ![De kamers op een telefoon, donker](docs/images/phone-rooms.png) | ![Het rustbeeld](docs/images/rest.png) |

## Wat het doet

- **Een dashboard dat vanzelf ontstaat** uit je apparaten: lampen, stekkers, verwarming en airco, gordijnen en zonwering, muziek en tv, energie, water, beveiliging en flows, met een blikvanger voor de accu.
- **Kamers**: een kaart per kamer met de lampen, de temperatuur en wat er speelt, en alles wat er staat op één tik afstand. Of het hele Overzicht per kamer.
- **Niets gevaarlijks met één tik**: ontgrendelen, een garagedeur openen en het alarm uitzetten vragen vasthouden, of stellen eerst een vraag.
- **Zelf inrichten**: tegels en secties verslepen, eigen namen en iconen, losse waarden, meer dashboards, een kleur per sectie. Stap voor stap ongedaan te maken, en als bestand te bewaren.
- **Licht, donker of automatisch**, elke basiskleur, ruim of compact, Nederlands en Engels.
- **Telefoon**: een eigen indeling met dimmen door een lamp vast te houden en te vegen.
- **Wandtablet**: een rustbeeld met een grote klok, de accu, temperaturen en wat aandacht vraagt, en 's nachts bijna zwart.
- **Zonder internet**: een appje op de Homey toont het dashboard op je eigen netwerk.
- **Keuken en tuin**: een oven, een kookplaat, een koelkast-vriezer, een afzuigkap, een ontvochtiger en een grasmaaier krijgen elk een eigen tegel; aanzetten wat warm wordt en de maaier starten vragen vasthouden of een bevestiging.
- **Agenda**: een widget met de afspraken van vandaag en de komende dagen, uit agendalinks die je in de instellingen van het appje toevoegt (de links blijven op de Homey), of uit de app IcalCalendar. Onderweg, op een gekoppelde telefoon, alleen de titels en tijden.
- **Toegankelijk**: alles werkt met het toetsenbord en een schermlezer, en "minder beweging" wordt gevolgd.

### Nieuw in 1.9.0

Alles hiervan kies je zelf; wie niets kiest, houdt het dashboard zoals het was.

- **Vegen op de telefoon**: een vinger naar links of rechts opent het volgende dashboard, dat als schets naast de pagina mee in beeld schuift. Per telefoon uit te zetten.
- **Pop-ups**: een tik op een tegel kan een sectie, een heel dashboard of een kamer openen in een venster boven de pagina. Een sectie kan ook ingeklapt staan tot één rij die zo opengaat; wat op alarm staat, blijft in beeld.
- **Waarden in je eigen teksten**: in een begroeting, een titel, de blikvanger en een notitie kunnen waarden staan, zoals de tijd of wat een apparaat zegt, die vanzelf bijwerken. Het veld helpt met invullen en zegt wat er niet klopt.
- **Eigen CSS gaat verder**: ze kan de binnenkant van een tegel, een sectie, de blikvanger, een pop-up en het rustbeeld heel anders tekenen. Een alarm neemt altijd de hele tegel over, en hoe een slot of garagedeur ervoor staat, zegt het dashboard zelf.
- **Zuinig tekenen**: een apparaat waarvoor de eigen CSS van een thema te zwaar is, kan de vervaging en de doorlopende beweging ervan weglaten.
- **Sjablonen**: een sjabloon kan een tegel tekenen, gekozen uit de voorbeelden of zelf gemaakt met blokken. Een alarm is altijd de gewone rode tegel, en een sjabloon van een ander werkt pas nadat iemand thuis ja zei.
- **Letters, iconen en vormen**: een thema kan een van zes extra letters krijgen, een van drie extra sets iconen, 35 vormen voor tegels en voor wat achter een icoon ligt, en een eigen beweging. Een letter, icoon of vorm kan ook een eigen bestand zijn. Een alarm houdt de gewone vorm, het gewone icoon en een letter van het dashboard zelf.
- **Meer met een tegel**: een tik, vasthouden en een dubbeltik kunnen elk iets doen dat je zelf kiest. Sloten, garagedeuren en alarmen schakelen daar nooit mee. Een tegel of sectie kan alleen op telefoons, tablets, wandtablets of laptops staan; wat op alarm staat, is op elk scherm te zien.
- **Stijlpakketten**: een thema dat je deelt, neemt zijn sjablonen, eigen CSS, foto’s, letters en iconen mee. Voor er iets binnenkomt, zie je wat erin zit; het werkt pas nadat iemand thuis ja zei, en je kunt ook alleen de kleuren nemen.
- **Kleuren die het huis volgen**: een kleur van een thema kan de lucht, het weer, het seizoen, een lamp of een getal van een apparaat volgen. Tekst blijft leesbaar en een alarm blijft opvallen.
- **Iconen die bewegen**: twaalf iconen kunnen bewegen zolang iets draait, zoals een ventilator of een wasmachine. Staat uit tot je het kiest.
- **Je eigen foto’s**: achter een dashboard of een sectie, en als fotolijst op het rustbeeld van een wandtablet.
- **Cijfers achter de komma**: een energieprijs staat er vanzelf tot op een tiende cent, zoals 0,235 €/kWh, en van elk getal op een tegel kies je zelf hoeveel cijfers het heeft. Dat geldt overal waar de waarde staat, ook in de grafiek.
- **Een lijstje**: een widget om af te vinken, zoals de boodschappen, op elk apparaat gelijk.
- **Een plattegrond**: teken je huis, zet je apparaten erop en bedien ze daar. Een slot of garagedeur vraagt ook hier vasthouden of een bevestiging.
- **Heel scherm**: één widget van jezelf vult het hele scherm. Een alarm komt er altijd overheen.
- **Zelf een widget maken**: in de werkbank, in het dashboard zelf, met een proef ernaast. Een widget kan ook alle tegels van een soort tekenen. Hoe het werkt, staat in [docs/widgets.md](docs/widgets.md) (Engels).
- **Kleine panelen aan de muur**: een dashboard kan voor een klein paneel zijn, zoals de Sonoff NSPanel Pro. Het heeft pagina’s van zes grote tegels, met de tijd bovenaan, en je veegt van pagina naar pagina. Zie [Een klein paneel aan de muur](#een-klein-paneel-aan-de-muur).
- **Oudere browsers**: het dashboard werkt vanaf versie 107 van Chrome en Android System WebView. Een oudere browser zegt dat hij te oud is, in plaats van een leeg scherm te tonen.
- **Lichter openen**: het dashboard laadt minder bij het openen.

Er is geen account en geen eigen server. Rondkijken kan zonder Homey, in een voorbeeldhuis of in een camper.

## Twee manieren om het te gebruiken

| | In de browser | Via het appje op de Homey |
|---|---|---|
| Waarvoor | Uitproberen, en [onderweg](#onderweg) | Elk apparaat thuis, ook zonder internet |
| Inloggen | Eén API-sleutel van je Homey, die in die browser blijft | Op elk apparaat één keer een code scannen |
| Dashboards | Per browser, of gelijk met de Homey als je hem koppelt aan het appje | Op de Homey, op elk apparaat gelijk |

## In de browser

Nodig: [Node.js](https://nodejs.org) 24 en npm 11.

```
npm install
npm run vendor
npm start
```

`npm run vendor` haalt de browserversie van `homey-api` op bij Athom en controleert die op een vaste controlesom. Zonder die stap werkt alleen de voorbeeld-Homey. `npm start` bouwt de app en opent `http://localhost:5274/`. De sleutel maak je op my.homey.app bij Instellingen → API-sleutels; het verbindscherm zegt welke rechten nodig zijn.

## Onderweg

Het dashboard staat ook online, op **https://diments.github.io/expressive-home/**. Rondkijken in het voorbeeldhuis of de camper kan daar meteen. Met een sleutel praat het thuis rechtstreeks met je Homey, en onderweg via de Homey-cloud.

- Maak voor elke telefoon een **eigen sleutel**, met de naam van die telefoon. Raak je de telefoon kwijt, verwijder dan op my.homey.app alleen die sleutel.
- Zet de pagina **eerst op je beginscherm** en verbind daarna, vanaf het beginscherm. Op een iPhone heeft een web-app op het beginscherm een eigen opslag, die Safari niet na zeven dagen wist.
- De pagina komt van GitHub, je sleutel niet: die blijft in je browser en gaat alleen naar je Homey. Wie je ontgrendelde telefoon heeft, kan wat je sleutel mag; slot, garage en alarm vragen altijd om vasthouden of bevestigen.
- Binnen een andere website opent het dashboard niet; open het in een eigen tabblad.
- **Dezelfde dashboards als thuis**: heb je het appje op je Homey, kies dan in de Homey-app bij de instellingen van Expressive Home **Een telefoon voor onderweg koppelen**, en typ de code van acht cijfers op de telefoon bij Instellingen → Gelijk met je Homey. Daarna zijn indeling, thema's en widgets hier en thuis hetzelfde, via de Homey-cloud; ook de widgets van je apps en de Agenda werken hier. Eigen widgets verander je alleen thuis, en widgets van apps zet je alleen thuis neer.

## Op de Homey

Nodig: een Homey Pro, en één keer internet om te installeren.

```
npm install
npm run homey-app
cd homey-app
npm ci
npx homey@4.6.3 login
npx homey@4.6.3 app install
```

Open daarna de instellingen van het appje: Meer → Apps → Expressive Home → Instellingen. Scan de code met de camera van een tablet, telefoon of laptop op dezelfde wifi, en tik op Koppelen. Zonder camera open je het adres (`http://<ip-adres van je Homey>:8790`) en typ je de code over. Per apparaat kies je of het ook mag bewerken.

Een flow starten vanaf het dashboard kan met de kaart van Expressive Home: "Er is op een dashboardknop gedrukt". Elke naam op die kaart is een knop op het dashboard. Andere flows mag een app van Homey niet starten; daarvoor kun je in de instellingen een API-sleutel met alleen het recht "Flows starten" toevoegen.

De verbinding is `http` en dus niet versleuteld. Gebruik hem alleen op je eigen netwerk, en zet de poort nooit open naar het internet.

### Een klein paneel aan de muur

Een klein bedienpaneel kan een eigen dashboard krijgen, met pagina's van zes grote tegels.

1. Kies op een laptop of tablet **Bewerken** en maak een nieuw dashboard. Zet **Voor een klein paneel** aan. Het staat niet in de lijst met je gewone dashboards; je vindt het tijdens het bewerken bij **Panelen**.
2. Zet er tegels op en maak er pagina's bij. Je ziet alles in het klein, zoals het op het paneel wordt.
3. Open het adres van het appje op het paneel en koppel het met de code, zoals elk ander apparaat. Een klein, vierkant scherm vraagt daarna één keer welk paneel het is; op een ander kies je het zelf bij **Instellingen**, onder **Dit apparaat begint met**.

Wat het paneel moet kunnen:

- **Een eigen webpagina openen.** Op de meeste panelen met Android lukt dat pas met een kiosk-app, zoals Fully Kiosk. Die zet je er zelf op; hoe dat gaat, verschilt per paneel en per versie van de fabrikant.
- **Versie 107 of nieuwer van Android System WebView of Chrome.** Oudere panelen, zoals de Sonoff NSPanel Pro 86, hebben vaak een veel oudere. Het dashboard zegt dat dan, met de versie die het vond. Bijwerken gaat buiten het dashboard om, op sommige panelen alleen met ADB (een hulpmiddel op een computer), en niet elke fabrikant laat het toe.
- Van de **Rithum Switch** weten we niet of hij een eigen webpagina kan openen. Heb je er een, laat het dan weten.

De pagina's zijn nagekeken in een browser op de maat van zo'n paneel, nog niet op elk paneel zelf.

## Werkt er iets niet, of heb je een idee?

Open een [issue](https://github.com/DIMENTS/expressive-home/issues): wat je deed, wat je zag, op welk apparaat en in welke browser, en welke Homey Pro je hebt. Laat sleutels, codes, adressen en de namen van je apparaten weg. Nederlands mag.

## Bouwen en testen

| Opdracht | Wat het doet |
|---|---|
| `npm run dev` | Ontwikkelserver op `http://localhost:5273/`, met `galerij.html` voor alle onderdelen naast elkaar |
| `npm run check` | Types en tests |
| `npm run build:pages` | Alleen de app, zoals hij op GitHub Pages komt, in `dist-pages/`; bij elke push naar `main` doet `.github/workflows/pages.yml` dat |
| `npm run smoke` | De gebouwde app in Chromium en WebKit (eerst één keer `npm run vendor` en `npx playwright install chromium webkit`) |
| `npm run smoke:homey` | Het appje op de Homey en zijn instellingen, met een nagebootste Homey |
| `npm run readme-images` en `npm run store-images` | De plaatjes, uit het voorbeeldhuis (eerst één keer `npm run build`) |
| `npm run app-store` | Bouwt het appje en laat het hulpmiddel van Homey het nakijken voor de winkel |

De code is TypeScript met [Lit](https://lit.dev) en zonder ander raamwerk. Alle uitleg in de code is Engels.

## Licentie

Copyright © 2026 DIMENTS. [GPL-3.0](LICENSE). Met als aanvullende toestemming onder artikel 7 van die licentie: je mag dit programma samenvoegen met het pakket `homey-api` van Athom B.V. en het geheel verspreiden.

De voorbeelden in `docs/widgets/` vallen onder de [MIT-licentie](docs/widgets/LICENSE).

Gebruikt: [Lit](https://lit.dev) (BSD-3-Clause), [ical.js](https://github.com/kewisch/ical.js) (MPL-2.0, in het appje op de Homey) en [Material Color Utilities](https://github.com/material-foundation/material-color-utilities) (Apache-2.0). `homey-api` is van Athom en zit niet in deze map; het wordt bij het installeren opgehaald.

De letters zijn Google Sans Flex, Fraunces, JetBrains Mono, Outfit, Atkinson Hyperlegible Next, Nunito en Oswald (alle OFL-1.1). De iconen zijn [Material Symbols](https://fonts.google.com/icons) (Apache-2.0), [Phosphor](https://phosphoricons.com) (MIT), [Lucide](https://lucide.dev) (ISC, en MIT voor wat van Feather komt) en [Tabler](https://tabler.io/icons) (MIT). Ze komen mee met het dashboard, dus tijdens het gebruik wordt er niets bij een ander opgehaald. Hun licenties staan in [`public/licences.txt`](public/licences.txt), dat als `licences.txt` met elke bouw meegaat.

Dit project hoort niet bij Athom of Google. Homey is een merk van Athom B.V.; Material Design is van Google.
