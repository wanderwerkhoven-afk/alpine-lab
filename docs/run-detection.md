# Afdalingsdetectie — experimentele eerste versie

De KPI telt afzonderlijke afdalingen, niet het aantal hoogtemeters.
Dezelfde RunDetector wordt gebruikt tijdens opname en bij heranalyse van
opgeslagen sessies. De mini-grafiek toont aantallen per tijdvak.

Een afdaling vereist 150 m horizontale GPS-trajectafstand, 40 m netto daling,
30 s duur en 100 m trajectafstand met snelheid >= 3 m/s. Snelheid komt uit de
browser wanneer bruikbaar, anders uit het betreffende GPS-segment.
Hoogte wordt gefilterd met een mediaan over vijf seconden. Een liftachtige
stijging (35 m boven het dalpunt; minstens 20 s sinds de stijging 8 m bereikte)
sluit een afdaling af. Een laatste kwalificerende afdaling telt ook bij een
normaal beëindigde sessie, ook zonder volgende lift. Een onvolledig traject
bij een meetonderbreking wordt niet als voltooide afdaling aangemerkt.

GPS-nauwkeurigheid <= 30 m, hoogtenauwkeurigheid <= 15 m, maximaal 15 s tussen
geldige fixes. Minder dan 30 s aaneengesloten geldige data: geen getal.
Korte rust of kleine heuvels sluiten de afdaling niet af. Bij meetgaten kan
de telling te laag zijn. Afstand, duur en hoogteverschil worden geschat;
een stijging is geen bewezen rit in een skilift. De detectie kan andere snelle
dalende activiteiten niet uitsluiten. Valideer de drempels op gelabelde
echte skiafdalingen en liftritten voordat je nauwkeurigheidsclaims doet.
