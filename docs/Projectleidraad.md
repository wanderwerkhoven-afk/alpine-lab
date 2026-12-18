# Alpine Lab — Projectleidraad

**Versie:** 1.0 · 16 december 2026  
**Status:** richtinggevend ontwikkelplan  
**Einddoel:** een installeerbare Progressive Web App (PWA) voor iPhone; een native iOS-app is voorlopig buiten scope.

## Visie
Een zelfstandige ski-performance-tracker, geïnspireerd op de functionaliteit van Nieve, met een eigen ontwerp en eigen analysealgoritmen. De nadruk ligt op inzicht in skitechniek via fysische modellen, sensorfusie en uiteindelijk machine learning.

## Fase 1 — Sensorregistratie
- Uitlezen van accelerometer (met en zonder zwaartekrachtcomponent), gyroscoop, oriëntatie en GPS via browser-API's.
- Toestemmingen en registratie via HTTPS, start/pauze/stop en live dashboards.
- Berekenen van totale G-belasting, snelheid, afstand en hoogteverschil indien beschikbaar.
- Ruwe data met timestamps, eenheden, effectieve samplingfrequentie en kwaliteitsindicatoren opslaan; export naar CSV voor Python-analyse.
- Testen op een echte iPhone, inclusief schermvergrendeling en meetonderbrekingen.

## Fase 2 — Fysische ski-analyse
- Kalibratie, coördinatentransformaties, filtering en sensorfusie van GPS en bewegingssensoren.
- Automatische detectie van links- en rechtsbochten, bochtduur, belasting per bocht en symmetrie.
- Schatten van laterale versnelling, bochtradius, lichaamshelling en ritme; onderscheid maken tussen direct gemeten en afgeleide grootheden.
- Herkennen van liften, stilstand en afdalingen; onderzoeken van airtime en landingsbelasting.
- Valideren met herhaalde praktijktests en referentiemetingen waar mogelijk.

## Fase 3 — AI Ski Coach
- Onderzoeken van classificatie van carving versus slippende bochten, op basis van gelabelde en gevalideerde trainingsdata.
- Analyse van consistentie, ritme, verschillen tussen linker- en rechterbochten en voortgang per sessie.
- Persoonlijke feedback, met onzekerheidsindicaties en zonder onbewezen claims over skitechniek.

## Fase 4 — Volwaardige PWA
- Mobile-first, originele interface; installatie op het iPhone-beginscherm.
- Offline app-shell, lokale meetsessies en herstel van opgeslagen data na herstart.
- Sessies, skidagen, afdalingshistorie, persoonlijke records en vergelijkingen.
- GPS-routevisualisatie en waar haalbaar offline pistekaarten met passende databronnen en licenties.
- Export en privacy: lokale opslag standaard, expliciete toestemming voor sensordata, geen verplichte cloudopslag.

## Technische uitgangspunten
- Totale specifieke kracht in g: norm van accelerometerdata inclusief zwaartekrachtcomponent gedeeld door 9,80665 m/s². Stilstaan geeft circa 1 g.
- Centripetale versnelling: v²/r. De resulterende belasting sqrt(1+(v²/(r*g0))²) geldt alleen voor een vereenvoudigde horizontale bocht; geen universeel skimodel.
- Telefoonoriëntatie is niet gelijk aan ski- of lichaamsoriëntatie. Een daadwerkelijke kanthoek is niet rechtstreeks meetbaar met alleen een losse telefoon; schattingen vereisen kalibratie en validatie.
- Web-API's bieden geen gegarandeerde vaste samplingfrequentie, geen betrouwbare continue meting bij vergrendeld scherm en geen directe barometertoegang op iPhone. Detecteer en markeer ontbrekende data; houd rekening met energieverbruik. PWA blijft het voorlopige einddoel ondanks deze beperkingen.
- Bouw eerst een betrouwbare datalogger; voeg pas daarna afgeleide fysische metrics en ML toe.

## Eerste mijlpaal
Een HTTPS-prototype waarmee de gebruiker tijdens een actieve meetsessie op de iPhone acceleratie, G-belasting, gyroscoop en GPS live kan bekijken, opslaan en exporteren. De werkelijke meetfrequentie, uitval en achtergrondbeperkingen worden daarbij getest voordat aanvullende analyses worden gebouwd.

## Voorlopige technologiesuggesties
TypeScript/JavaScript, browser DeviceMotion/DeviceOrientation/Geolocation, IndexedDB, Service Worker en Web App Manifest. Python (NumPy, Pandas, SciPy, scikit-learn) voor offline analyses en modelontwikkeling. De precieze frontend-stack wordt later gekozen.

## Experimentele IMU-bochtdetectie (v0.2)
- Gebruik de gekalibreerde beweging van de telefoon alleen binnen GPS-gedetecteerde afdalingen. Projecteer rotatiesnelheid op de richting van de OS-zwaartekrachtvector (beta/X, gamma/Y, alpha/Z) en trek de laatst bevestigde rustbias af. Middel tot tijdvakken van 50 ms; filter op werkelijke tijd.
- Hysterese, minimale duur/hoekverandering, telefoonpositie, rotatiesnelheid en acceleratie reduceren onbruikbare kandidaten. Bij bekende lage snelheid wordt geen bocht gedetecteerd. Zonder snelheid zijn kandidaten afzonderlijk aangeduid als lagere zekerheid.
- Controleer voor links/rechts het teken van de projectie met betrouwbare GPS-koersveranderingen en een beperkte vertraging. Zonder voldoende correlatie blijft het teken voorlopig. GPS wordt niet gebruikt om de individuele IMU-bochtsegmenten te bepalen.
- Horizontale radius is de verhouding tussen de tijdens het bochtinterval gemeten snelheidsintegraal en de geïntegreerde absolute geprojecteerde rotatie, uitsluitend waar beide bruikbaar zijn. Toon een ontbrekende radius als onbekend; eis voldoende dekking en een plausibele horizontale acceleratie. Geen visuele interpolatie over ontbrekende snelheid voor statistieken.
- Dit blijft een telefoonrotatiemodel. Telefoonhantering, ski-/lichaamsrotatieverschillen en onbekende referentielabels beperken zowel tellingen als radii. Asymmetrie is geen techniekbeoordeling. Valideer afzonderlijk met gelabelde links- en rechtsbochten op sneeuw.
