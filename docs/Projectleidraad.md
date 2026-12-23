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

## Experimentele gyro/G-detector (on-snow iteratie)
- Ruwe IMU/GPS-export blijft onveranderd; analyse maakt 50 ms-tijdvakken, met éénzijdige laagdoorlaat op verticale gyro, horizontale versnelling en gemiddelde specifieke kracht (tijdconstante 180 ms). Gebruik werkelijke tijd, sluit tijdvakken bij ontbrekende samples, kalibratiewissels en onderbrekingen. Ruwe G-piek is afzonderlijk van gefilterde piek.
- Kandidaten vereisen verticale rotatie (10°/s, 16° geïntegreerd, minstens 350 ms), ondersteuning door gefilterde specifieke kracht (gemiddelde absolute afwijking van 1 g minstens 0,045 g of gefilterde piek minstens 1,10 g), horizontale acceleratie, telefoonpositie en snelheid binnen een GPS-afdaling. De G-grens van 4,5 g wordt getoetst op het gefilterde signaal, niet op een geïsoleerde piek. Dit is geen meting van de belasting van het lichaam.
- Ongekalibreerde maar geschikte pocketmetingen kunnen voorlopige bochtkandidaten opleveren: geen radius, duidelijk lager vertrouwen. Alleen echte rustreferenties wijzigen de kalibratiestatus. Automatisch herstel mag een GPS-bevestigd stabiel venster van 3,5 s gebruiken met dezelfde RMS- en samplekwaliteitseisen; reguliere rustreferenties blijven 5 s.
- Opeenvolgende kandidaten in dezelfde richting worden gemarkeerd voor controle; ze worden niet automatisch geforceerd of samengevoegd. Drempels zijn gekalibreerd op twee afdalingen met handmatige totaaltellingen; onafhankelijke event- en richtingsvalidatie ontbreekt.
- G-belastingsgrafiek gebruikt 2 Hz-laagdoorlaat; bochtsignalen tonen afzonderlijke 180 ms filtering. GPS-snelheid en hoogte blijven op de eerder ingevoerde visuele profielmethodes; geen statistische reconstructie over gaten.
- Pauzeren gebeurt direct na bevestiging; optionele reden (keuzelijst of eigen tekst) wordt lokaal als marker aan het pauzebegin gekoppeld en in de analyse getoond.

## Lokale analysecache
- Bij afronden worden ruwe monsters eerst opgeslagen. Daarna worden de afgeleide KPI's, routepreview en volledige analyse (incl. grafiekreeksen en bochten) in afzonderlijke IndexedDB-stores bewaard.
- Het overzicht leest uitsluitend kleine samenvattingen; detailanalyse leest de opgeslagen analyse. Oudere afgesloten sessies worden eenmalig na elkaar opgebouwd wanneer geen opname loopt.
- Caches zijn afgeleid en wegwerpbaar: versienummer verhogen bij wijzigingen in het analysemodel. Nieuwe monsters, statuswijzigingen en verwijderen maken de cache ongeldig. Een sessienaam wijzigen verandert geen analyse.
- Meetrecords en exports blijven de bron; quota-/cachefouten mogen het opslaan van ruwe gegevens niet onmogelijk maken. Actieve/gepauzeerde sessies gebruiken geen definitieve analysecache.

- Het overzicht Jouw ski-avontuur toont de netto gemeten sessieduur (zonder gemarkeerde handmatige pauzes). Werkelijk niet-ingedeelde tijd blijft zichtbaar. De aparte pauzetijdlijn bewaart de daadwerkelijke pauze-intervallen, ook zonder opgegeven reden.
- Stopt de gebruiker expliciet binnen maximaal tien minuten na de laatste pauze, dan eindigt de afgeleide tijdlijn bij het pauzebegin; die afsluitende pauze en reden worden niet weergegeven. Eerdere pauzes en langere afsluitende pauzes blijven staan. Ruwe markers en export blijven ongewijzigd.

## Kaartcorrectie van liftlijnen
- De online kaart kan gemeten liftstukken visueel op OSM-aerialway-geometrie leggen. Een reeks bevestigde liftpunten, voldoende voortgang en nabijheid tot dezelfde kabel zijn vereist; ambigue parallelle kabels, harde onderbrekingen en ski-edges worden niet geforceerd gekoppeld. De kaart vermeldt de geschatte weergave; classificatie, ruwe GPS, statistieken en export veranderen niet.
- Overpass ontvangt uitsluitend een afgeronde regionale bounding box wanneer de kaart wordt geopend. De kaartgeometrie wordt lokaal hergebruikt gedurende zeven dagen; indien offline of niet beschikbaar blijft de normale GPS-weergave actief.

- Achteraf gewijzigde pauzenamen zijn lokale sessiemetadata, gekoppeld aan het originele pauzebegin. Een lege naam toont “Pauze”; de oorspronkelijke markers en de analysecache blijven onveranderd.

## Sneeuwcondities en sessiemetadata
- Open-Meteo levert automatisch de modelmatige sneeuwhoogte (meter naar cm), sneeuwval van de laatste 24 volledige modeluren en verwachte sneeuwval voor de volgende 24 modeluren. Ontbrekende uren maken de som onbekend; nul is een geldige waarde. De hoogte is geen meting van geprepareerde pistes of kunstsneeuw. De kaart toont representatieve gebiedshoogtes, niet de exacte route.
- Een officieel pistebericht blijft een afzonderlijke bron. De gebruiker kan optioneel sneeuwhoogtes, verse sneeuw, sneeuwkwaliteit, liftstatus en open pistekilometers met rapportdatum invullen en corrigeren. Geen automatische scraping zonder bevestigde hergebruiksvoorwaarden; de officiële gebiedswebsite blijft bereikbaar via een link.
- Bij afsluiten wordt de sneeuwsnapshot voor het GPS-afgeleide gebied asynchroon opgeslagen in de lokale sessiemetadata, onafhankelijk van de analyse- en weercaches. De snapshot gebruikt het tijdstip van de sessiestart en behoudt de oorspronkelijke modelwaarden. Als het ophalen niet lukt of het gebied onbekend blijft, kan de gebruiker de afgesloten sessie openen en de ontbrekende snapshot alsnog ophalen. Een handmatig rapport is alleen geldig op de betreffende lokale Oostenrijkse datum; het kan achteraf worden gecorrigeerd. De ruwe sensorregistratie wordt niet gewijzigd.


## Robuuste activiteitsclassificatie bij matige GPS-nauwkeurigheid
- Bij geaccepteerde GPS-fixes met horizontale nauwkeurigheid >15 en ≤30 m kan de gerapporteerde snelheid uitsluitend als ondersteunend bewijs voor skiën dienen. Vereist: een reeds bevestigde afdaling, lokale robuuste dalende hoogtetrend, bewegingssnelheid en geen gedetecteerde lift of stilstand. Pauzes, harde GPS-onderbrekingen en ontbrekende waarden worden niet overbrugd.
- De strikte snelheidsfilter van 15 m blijft ongewijzigd voor snelheids-KPI’s, bochtradius en snelheidsgrafieken. De nieuwe classificatie beïnvloedt skitijd en routekleur, niet de ruwe meetdata of bochtentelling. Verhoog de analysecacheversie zodat bestaande sessies opnieuw worden geanalyseerd.


## Stilstand op de routekaart
- Bewaar de door de bestaande activiteitsclassificatie bevestigde stilstandintervallen. Vouw alleen aaneengesloten GPS-punten met een compacte geografische spreiding (maximaal 30 m rond de mediaan) binnen zo'n interval samen tot één visueel stilstandpunt. Gebruik de coördinaatmediaan en behoud de aankomst- en vertrekroute, tijdsduur en harde meetonderbrekingen. Grote verplaatsingen en niet-ingedeelde periodes zonder stilstandbewijs blijven zichtbaar.
- De kaart toont een kleine stip met bij aanklikken de duur; het raster en de sessiepreview gebruiken dezelfde opgeschoonde route. Classificatie, afstand, snelheid, ruwe meetdata en bochten blijven ongewijzigd. De kaart is een geschatte weergave.

## Gemeten ski-onderbrekingen herstellen
- Een onbekend interval tussen bevestigde skistukken van 3–45 s mag alleen worden geclassificeerd als skiën bij doorlopende verse GPS-fixes (max. 2,5 s tussen observaties), samengestelde IMU-beweging, overwegend gemeten snelheid ≥2,5 m/s, robuuste hoogtedaling en netto verplaatsing. Matige GPS-nauwkeurigheid tot 45 m levert uitsluitend classificatiebewijs. Gedetecteerde lift, stilstand, expliciete pauzes en harde onderbrekingen zijn uitgesloten.
- Een gemiste afdaling kan onafhankelijk van de primaire hoogtedetector worden herkend uit deze ski-intervallen, nabije gemeten liftcontext, IMU-dekking en de normale minimale afstand, hoogtedaling en duur. Alleen geaccepteerde bewegingsedges dragen bij aan de afdalingsafstand. Herkende afdalingen worden niet dubbel geteld. De bochtenanalyse kan nu ook de IMU van zo'n afdaling beoordelen; dit blijft een schatting.
- De ruwe sensorregistratie, totale GPS-afstand en strikte snelheids-KPI blijven ongewijzigd. Grenswaarden zijn prototypewaarden die op meerdere gelabelde skidagen moeten worden gevalideerd. Analysecacheversie 24.

## Afdalingen over pauzes heen
- Een afdaling en een bewegingssegment zijn verschillende begrippen. Herstel een gemeten afdalingfragment ook wanneer er maximaal drie minuten tussen de lift en het begin van de bevestigde ski-activiteit zit (bijvoorbeeld wachttijd bij het bergstation).
- Combineer twee kandidaat-afdalingen aan weerszijden van één afgesloten handmatige pauze alleen zonder geclassificeerde lift ertussen, met aan beide kanten voldoende verse, geaccepteerde GPS-fixes binnen 15 s van de grens (max. 20 m horizontale en 15 m verticale nauwkeurigheid), en met robuuste positiecentra binnen 40 m en 15 m hoogteverschil. Fragmenten moeten binnen drie minuten aan de pauze grenzen. Bij onvoldoende bewijs niet samenvoegen.
- Bewaar samengevoegde fragmenten als afzonderlijke tijdsintervallen binnen één afdaling. Som uitsluitend hun gemeten afstand, netto hoogtedaling en duur; IMU-bochten en snelheidsstatistieken worden per fragment beoordeeld. Geen afgeleide beweging in de pauze. Een eventuele niet-geregistreerde lift tijdens een pauze kan niet worden bewezen.
- Drempels zijn voorlopig; valideer met meerdere gelabelde sessies. Analysecacheversie 25.

## Experimenteel probabilistisch activiteitsmodel (shadow mode)
- Multinomiale logistische regressie met zes fysische features per niet-overlappend venster van 12 s: mediane GPS-snelheid en MAD, robuuste verticale snelheid, log(1+RMS verticale gyro), log(1+RMS horizontale versnelling) en het 90e percentiel van |g−1|. Standaardisatie wordt uitsluitend op trainingsvensters gefit.
- Alleen vensters met voldoende gelijktijdige GPS- en IMU-waarnemingen (minimaal 9 GPS-fixes en 168 afzonderlijke 50 ms-tijdvakken), continuïteit en geschikte kwaliteit. Geen vensters over expliciete pauzes, harde meetonderbrekingen of ongeldige meetwaarden. Tot 45 m GPS-nauwkeurigheid uitsluitend voor modelanalyse. Geen wijzigingen in de bestaande KPI's, route of afdalingsteller.
- De drie modeluitkomsten skiën/lift/stilstand hebben softmaxscores, nog niet gekalibreerd als echte kansen. Een keuze vereist score ≥0,80, fysisch plausibele snelheid/verticale trend en minstens twee aansluitende vensters met dezelfde keuze. Anders onthouden.
- Eerste training op 240 vensters met ≥90% overeenstemming met één bestaand algoritmisch referentielabel. Test per buiten training gehouden dagdeel binnen één sessie, zonder random overlappende windows: 226/240 ruwe overeenkomsten, 179/240 na onthouding, alle 179 overeenkomstig referentie. Dit is geen onafhankelijke nauwkeurigheid of generaliseerbaarheid.
- Het model blijft parallel aan de bestaande classificatie. Sessieanalyse > Overzicht > Activiteitsmodel toont lokale diagnostiek en modelkeuzes zonder eenduidig referentielabel (ook gemengde vensters). Geen automatische herclassificatie. Eerst handmatig gelabelde vensters over meerdere onafhankelijke skidagen, daarna test per achtergehouden dag, onzekerheidskalibratie en pas dan gecontroleerde integratie.
- Hertrain lokaal: normaliseer CSV tot AnalysisSample JSONL; draai `node --experimental-strip-types scripts/activity-model-features.mjs in.jsonl features.json`, vervolgens `python scripts/train-activity-model.py features.json --output src/analytics/activityModelWeights.ts` (numpy/scikit-learn nodig; meerdere featurebestanden geven leave-one-session-out). Bewaar alleen coëfficiënten en geaggregeerde tests in GitHub; geen persoonlijke meetreeksen, locaties of vensterexports. Analysecacheversie 26.
- Extra overdrachtstest op een andere sessie die niet voor training of afstelling van de coëfficiënten is gebruikt: 656 bruikbare vensters, 552 met een eenduidig bestaand referentielabel; 530/552 overeenkomst voor argmax en 459/460 overeenkomst na onthouding. Eén liftvenster wordt zelfs na de onzekerheidsfilter als skiën ingedeeld. Ook deze labels zijn algoritmisch; de shadow-mode beperking blijft van kracht.

## Daloverspannende kabelbanen
- Een dalende GPS-hoogte kan ook bij een lift horen. Detecteer offline aaneengesloten vensters van 10 s met verse GPS-snelheid en rustige IMU (verticale gyro RMS ≤15 °/s, horizontale versnelling RMS ≤1,1 m/s², 90e percentiel van |g−1| ≤0,12 g), minstens 90 s duur en stabiele kruissnelheid. Geen onderbreking in de gemeten GPS/IMU of expliciete pauze overbruggen.
- Bevestig onafhankelijk een traject met minimaal 500 m voortgang, beperkte zijwaartse afwijking, geen grote omkering en een robuust hoogteprofiel met minstens 35 m daling én daaropvolgende stijging. Alleen voldoende nauwkeurige positie-/hoogteankers bepalen de geometrie; slechte fixes ondersteunen uitsluitend de gerapporteerde snelheid. Overschrijf ski- en stilstandintervallen binnen de bevestigde lift; speel de afdalingsteller opnieuw af zonder de kabelbaan.
- Alleen binnen zo'n bevestigd continu gemeten transitverloop mag de kaart een positioneel gat tot 150 s langs dezelfde ondubbelzinnig gematchte OSM-kabel tonen. Geen nieuwe GPS-punten, afstand of snelheid berekenen; zonder betrouwbare OSM-match blijft het positionele gat zichtbaar.
- Voorlopige drempels, afgesteld met een praktijkrit over een dal. Testregressie op een andere sessie en synthetische kabel-, ski- en uitvalgevallen. De ruwe GPS-statistiek, export en het experimentele shadow-model blijven afzonderlijk. Analysecacheversie 27.

## Consistente liftsegmenten en station-tot-station kaartweergave
- Een reeds bevestigde stijgende lift kan met aaneengesloten rustige GPS/IMU-vensters worden verlengd. Vereist minimaal 45 s, 150 m netto voortgang, 35 m netto stijging en minstens 15 s / 35% onafhankelijke liftankers. In de buurt van die ankers is een lagere kruissnelheid toegestaan. Voor daloverspannende kabels blijven de strengere 90 s/500 m-eisen gelden.
- Voor kaartweergave kan een geaccepteerde GPS-fix bij de OSM-terminal de kabel in beide richtingen vervolledigen wanneer het tussenliggende IMU-signaal continu rustig is en geen expliciete onderbreking optrad (max. 120 s). Alleen de kaart wordt aangepast; wachttijd en ontbrekende GPS-posities worden niet als gemeten lifttijd of afstand toegevoegd.
- Kleine aantallen positie-uitbijters binnen een bevestigde lift mogen een eenduidige OSM-match niet breken. Geen snapping over ski-edges, ambigue parallelle kabels of echte opnameonderbrekingen. Het eerste en laatste kaartpunt worden alleen naar het werkelijke OSM-station verplaatst als de geobserveerde positie nabij de terminal ligt en de voortgang klopt.
- Bij een onbeschikbare Overpass-server volgt één alternatieve Overpass-aanvraag met dezelfde grof afgeronde regio. Een eerder gevalideerde kaartcache tot 90 dagen kan offline als fallback worden gebruikt. Ruwe sessiegegevens blijven lokaal. Analysecacheversie 28.

## Geschatte liftposities tijdens achtergrondonderbrekingen
- Een gepaard `page_hidden` / `page_visible`-event ondersteunt een kaartreconstructie van een GPS-onderbreking van 20 s tot 20 min. Expliciete pauzes, sessieherstel, niet-gemarkeerde uitval en ski-edges worden niet overbrugd. De geaccepteerde positieankers (max. 30 m GPS-nauwkeurigheid) moeten binnen 45 m van dezelfde OSM-kabel liggen. Gebruik de terminal of bevestigde liftbeweging in dezelfde richting aan beide zijden.
- Zonder gemeten liftbeweging zijn beide tegenoverliggende stations, een gekarteerde passagierslift, plausibele reistijd en hoogteverschil vereist. Bij parallelle ambigue kabels, stilstand op hetzelfde station of een duidelijk dalende rit zonder liftbewijs blijft de onderbreking zichtbaar.
- Interpoleer langs de werkelijke OSM-polyline op booglengte met geschatte tijdstempels om de maximaal vijf seconden en op alle geometrieknopen. Toon dit als een doorlopende groene liftlijn; vermeld de geschatte achtergrondduur apart. De oorspronkelijke GPS-/IMU-waarnemingen, CSV-export, KPI's en bochten blijven onveranderd. Geen reconstructie zonder betrouwbare kaartgeometrie. Analysecacheversie 29; synthetische regressietests, nog geen validatie op handmatig gelabelde appwisselritten.

## Stilstand tijdens een bevestigde liftrit
- Kaartweergave toont een rit als doorlopende OSM-lijn, ook bij tijdelijke stilstand of GPS-oscillaties. Bij voldoende nauwkeurige liftankers en minimaal 150 m voortgang mag maximaal 90 m terugval (maximaal 35% van de voortgang) door GPS-ruis worden geaccepteerd; echte omkeringen en ski-edges blijven grenzen. GPS-only onderbrekingen tot 180 s mogen uitsluitend bij voldoende ankers voor/na en plausibele voortgang over dezelfde kabel worden overbrugd; expliciete pauzes, sessieherstel en niet-gepaarde achtergrondonderbrekingen blijven grenzen.
- Verwijder stilstandmarkers uitsluitend wanneer ze temporeel binnen een ondubbelzinnig gematchte rit vallen; ook zonder OSM mogen ze worden weggelaten bij bevestigde, nabijgelegen en uitgelijnde liftbeweging vóór en na het stilstandmoment, zonder ski- of opnamegrens. Handmatige pauzes en stations blijven zichtbaar. Ruwe data, KPI's en bochten blijven onveranderd; gereconstrueerde GPS-duur blijft apart aangegeven. Analysecacheversie 30. Drempels zijn voorlopig.

## Bochtlocatie op de kaart
- Aanklikken van een individuele IMU-bocht opent de bestaande routekaart schermvullend op het bijbehorende tijdsinterval. Een oranje marker en lijn markeren uitsluitend de geselecteerde bocht. Selectie en filter/pagina blijven beschikbaar na sluiten.
- Gebruik een geaccepteerde GPS-fix binnen de bocht of lineaire interpolatie tussen twee opeenvolgende betrouwbare fixes (max. 30 m nauwkeurigheid, max. 2,5 s tussen fixes). Geen interpolatie over meetonderbrekingen, lift of stilstand. Zonder voldoende GPS-data toont de app alleen de bochtdetails met een melding. Bij uitval van kaarttegels verschijnt de lokale gefocuste GPS-route. Alleen visuele schatting, geen wijzigingen aan ruwe data of analyse-KPI's.

## Appwissel bij een tussenstation
- De kaart kan na terugkeer uit een andere app een onderbreking over een tussenstation én de daaropvolgende vertraagde GPS-herstelperiode reconstrueren. Vereist zijn onafhankelijk gematchte liftbewegingen vóór en na het gat, een geregistreerde achtergrondonderbreking, maximaal 180 s tussen de eerste teruggekeerde fix en de volgende bevestigde liftmatch, en een route die niet afwijkt van de kabelcorridor. Twee afzonderlijke OSM-kabels worden alleen verbonden bij aansluitende passagiersliftterminals (max. 45 m), passende rijrichting en plausibele reistijd. Ski-edges, handmatige pauzes, sessieherstel, niet-gemarkeerde onderbrekingen en ambigue liftmatches blijven grenzen.
- Reconstructie volgt de OSM-geometrie met geschatte posities maximaal vijf seconden uit elkaar; het is uitsluitend kaartweergave en geen aanvulling op ruwe sensordata, KPI's of export. Ook de tussenliggende GPS-herstelperiode kan in de weergegeven geschatte duur vallen. Synthetische regressies en lokale replay van een praktijkdataset met benaderde liftgeometrie; echte OSM-match en iPhone-weergave nog te verifiëren. Geen wijziging in analysecacheversie omdat de berekening bij kaartopening plaatsvindt.

## Vastgehouden GPS-posities tijdens een lift
- Een aaneengesloten reeks onbekende of stilstaande fixes tussen twee onafhankelijk bevestigde, gelijkgerichte liftbewegingen mag uitsluitend visueel worden verbonden als de volledige periode 5–180 s duurt, de positieankers betrouwbaar zijn en alle fixes binnen de routecorridor blijven. Voor een harde GPS-sprong is een expliciet in de analyse toegestane GPS-only onderbreking en voorafgaand minimaal vijf seconden vastgehouden GPS-positie vereist. Gebruik voor plausibiliteit de gehele periode, niet de duur van de sprong. Ski-edges, handmatige pauzes, lifecycle- en herstelonderbrekingen blijven grenzen.
- Bewaar de ankers bij kaartvereenvoudiging, verbind het interval langs een ondubbelzinnig gematchte OSM-kabel of als rechte, expliciet geschatte GPS-kaartlijn wanneer de kabelgeometrie niet beschikbaar is. Verberg alleen automatische stilstandpunten binnen zo'n bevestigd interval; echte ski-stops, handmatige pauzes en stations blijven zichtbaar. Ruwe data, tijdclassificatie, KPI's en export wijzigen niet. Lokale replay met benaderde liftgeometrie en synthetische regressies; exacte OSM-weergave nog niet op iPhone gecontroleerd.
