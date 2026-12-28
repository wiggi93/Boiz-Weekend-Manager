// "Gleich gedacht" categories. Broad enough that several answers come to
// mind, narrow enough that two people can hit the same one.
const GG_CATS = [
  // Essen und Trinken
  "Obst", "Gemüse", "Biersorte", "Cocktail", "Schnaps", "Pizzabelag", "Eissorte", "Käsesorte", "Süßigkeit", "Etwas zum Frühstück",
  "Gewürz", "Fast-Food-Kette", "Supermarkt", "Getränk auf einer Party", "Getreide", "Nudelsorte", "Brotsorte", "Wurstsorte", "Weinsorte",
  "Schokoriegel", "Chipssorte", "Kuchen", "Suppe", "Soße zu Pommes", "Beilage zum Schnitzel", "Etwas auf dem Döner", "Etwas auf dem Burger",
  "Etwas auf dem Grill", "Nudelsoße", "Salatsorte", "Nussart", "Beere", "Softdrink", "Teesorte", "Kaffee-Variante", "Italienisches Gericht",
  "Asiatisches Gericht", "Typisch bayerisches Essen", "Essen auf dem Weihnachtsmarkt", "Essen im Kino", "Snack im Freibad", "Etwas aus der Bäckerei",
  "Kater-Essen", "Essen, das Kinder hassen", "Etwas mit Käse überbacken", "Brotaufstrich", "Müsli-Zutat", "Zutat im Obstsalat", "Fischgericht", "Raclette-Zutat",
  // Tiere und Natur
  "Haustier", "Vogel", "Fisch", "Insekt", "Zootier", "Bauernhoftier", "Dinosaurier", "Hunderasse", "Meerestier", "Tier, das Angst macht",
  "Tier im Wald", "Tier in Australien", "Nachtaktives Tier", "Sehr schnelles Tier", "Sehr langsames Tier", "Tier mit Fell", "Giftiges Tier",
  "Baum", "Blume", "Planet", "Wetter", "Jahreszeit", "Naturkatastrophe", "Edelstein",
  // Orte
  "Hauptstadt in Europa", "Deutsche Stadt", "Bundesland", "Urlaubsland", "Insel", "Fluss", "Gebirge", "Meer", "Stadt in Italien", "Stadt in Spanien",
  "Stadt in den USA", "Land in Afrika", "Land in Asien", "Land in Südamerika", "Nachbarland von Deutschland", "Sehenswürdigkeit", "Berühmtes Bauwerk",
  "Großstadt weltweit", "Ort für ein erstes Date", "Ort, an dem man leise sein muss", "Ort, an dem man lange wartet", "Ort, an dem man friert",
  "Raum im Haus", "Reiseziel für den Junggesellenabschied", "Partystadt",
  // Sport und Spiele
  "Sportart", "Olympische Sportart", "Wintersportart", "Ballsportart", "Kampfsportart", "Wassersportart", "Fußballverein", "Fußballer", "Formel-1-Fahrer",
  "Tennisspieler oder Tennisspielerin", "Übung im Fitnessstudio", "Brettspiel", "Kartenspiel", "Trinkspiel", "Videospiel", "Spiel auf dem Schulhof", "Spielzeug",
  "Spielkonsole", "Pokémon", "Figur aus Super Mario",
  // Musik, Film, Berühmte
  "Musikinstrument", "Band", "Rapper", "Schlagerstar", "Sängerin", "Song zum Mitgrölen", "Weihnachtslied", "Musikrichtung", "Superheld", "Bösewicht aus einem Film",
  "Disney-Film", "Zeichentrickfigur", "Schauspieler", "Schauspielerin", "Serie", "Film, den jeder kennt", "Actionfilm", "Horrorfilm", "Comedian", "Fernsehmoderator",
  "Fernsehshow", "Märchen", "Figur aus Harry Potter", "Berühmter Erfinder", "Berühmter Maler", "Politiker", "Streaming-Dienst", "Kindersendung",
  // Marken und Technik
  "Automarke", "Schuhmarke", "Modemarke", "Smartphone-App", "Handymarke", "Sportmarke", "Parfümmarke", "Möbelhaus", "Drogerie-Artikel", "Fluggesellschaft",
  "Soziales Netzwerk", "Elektrogerät", "Küchengerät", "Werkzeug", "Etwas mit Akku", "Etwas mit Bildschirm", "Ding, das ständig kaputtgeht",
  // Alltag
  "Körperteil", "Beruf", "Beruf mit Uniform", "Traumberuf von Kindern", "Möbelstück", "Kleidungsstück", "Schmuckstück", "Schulfach", "Hobby", "Verkehrsmittel",
  "Farbe", "Emoji", "Haushaltsaufgabe", "Etwas im Kühlschrank", "Etwas im Badezimmer", "Etwas in der Handtasche", "Etwas im Handschuhfach", "Etwas auf dem Schreibtisch",
  "Etwas im Keller", "Etwas im Schlafzimmer", "Etwas im Garten", "Etwas im Büro", "Etwas, das man im Baumarkt kauft", "Etwas, das man online bestellt",
  "Etwas, das man oft verliert", "Etwas, das man beim Verlassen des Hauses mitnimmt", "Etwas, das man nie leiht", "Etwas, das man im Sommer trägt",
  "Etwas, das man im Winter trägt", "Männlicher Vorname", "Weiblicher Vorname", "Häufiger Nachname", "Name für einen Hund", "Name für eine Katze", "Spitzname für den Partner",
  // Eigenschaften
  "Etwas Rotes", "Etwas Gelbes", "Etwas Grünes", "Etwas Blaues", "Etwas Weißes", "Etwas Rundes", "Etwas Eckiges", "Etwas Weiches", "Etwas Klebriges", "Etwas Kaltes",
  "Etwas Heißes", "Etwas Schweres", "Etwas Teures", "Etwas Langweiliges", "Etwas Lautes", "Etwas, das stinkt", "Etwas, das gut riecht", "Etwas mit Rädern", "Etwas mit Knöpfen",
  "Etwas mit Löchern", "Etwas aus Holz", "Etwas aus Glas", "Etwas, das fliegt", "Etwas, das schwimmt", "Etwas, das leuchtet", "Etwas, das nachts Geräusche macht", "Etwas, das man faltet",
  // Anlässe und Situationen
  "Weihnachten", "Silvester", "Ostern", "Halloween-Kostüm", "Karnevalskostüm", "Hochzeit", "Kindergeburtstag", "Festival", "Oktoberfest", "Campingurlaub",
  "Etwas, das man am Strand braucht", "Etwas, das man beim Camping dabei hat", "Etwas im Handgepäck", "Etwas, das man auf eine einsame Insel mitnimmt", "Geschenk zum Geburtstag",
  "Geschenk für die Mutter", "Letzte-Minute-Geschenk", "Guter Vorsatz fürs neue Jahr", "Ausrede fürs Zuspätkommen", "Ausrede, um früher zu gehen", "Typisch deutsch",
  "Grund, nachts aufzuwachen", "Grund für einen Streit in der Beziehung", "Grund, eine Nachricht nicht zu beantworten", "Etwas, das man auf der Toilette macht",
  "Etwas, das man betrunken macht", "Etwas, das man beim ersten Date nicht sagt", "Etwas, das man im Flugzeug hasst", "Etwas, das im Urlaub schiefgeht",
  "Etwas, das Nachbarn nervt", "Etwas, wovor viele Angst haben", "Etwas, das Kinder ständig fragen", "Etwas, das man Oma erzählt", "Schlechte Angewohnheit",
  "Aberglaube", "Superkraft", "Schimpfwort (harmlos)", "Tanz", "Krankheit", "Etwas beim Zahnarzt", "Etwas beim Friseur", "Etwas in der Sauna",
];

module.exports = { GG_CATS };
