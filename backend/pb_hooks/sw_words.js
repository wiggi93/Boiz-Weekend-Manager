/// <reference path="../pb_data/types.d.ts" />

// Word catalog for "Stichwort": concrete German nouns, many with more than
// one meaning or lots of associations, so one clue can link several of them.
// Own list, curated for this app. Boards are drawn from here (no repeats
// within a Partie).

const SW_WORDS = [
  // Natur & Wetter
  "Welle", "Sturm", "Blitz", "Nebel", "Regenbogen", "Vulkan", "Gletscher", "Wüste", "Oase", "Insel",
  "Höhle", "Quelle", "Strand", "Klippe", "Wald", "Moor", "Wiese", "Sonne", "Mond", "Stern",
  "Komet", "Schnee", "Hagel", "Frost", "Feuer", "Asche", "Rauch", "Erde", "Sand", "Stein",
  // Tiere
  "Adler", "Fuchs", "Bär", "Wolf", "Biene", "Spinne", "Schlange", "Hai", "Wal", "Krake",
  "Pinguin", "Kamel", "Elefant", "Löwe", "Affe", "Pferd", "Esel", "Kuh", "Schwein", "Huhn",
  "Ente", "Gans", "Schwan", "Taube", "Eule", "Rabe", "Papagei", "Frosch", "Schnecke", "Krebs",
  "Maus", "Ratte", "Igel", "Hase", "Hirsch", "Fledermaus", "Käfer", "Ameise", "Mücke", "Qualle",
  // Essen & Trinken
  "Apfel", "Birne", "Zitrone", "Kirsche", "Erdbeere", "Banane", "Nuss", "Kartoffel", "Zwiebel", "Knoblauch",
  "Pilz", "Brot", "Brezel", "Butter", "Käse", "Wurst", "Ei", "Honig", "Zucker", "Salz",
  "Pfeffer", "Senf", "Suppe", "Pizza", "Nudel", "Kuchen", "Torte", "Keks", "Schokolade", "Bonbon",
  "Bier", "Wein", "Sekt", "Kaffee", "Tee", "Milch", "Saft", "Eis", "Popcorn", "Grill",
  // Zuhause & Dinge
  "Schlüssel", "Schloss", "Tür", "Fenster", "Dach", "Keller", "Treppe", "Wand", "Teppich", "Vorhang",
  "Spiegel", "Lampe", "Kerze", "Uhr", "Wecker", "Bett", "Kissen", "Decke", "Stuhl", "Tisch",
  "Sofa", "Schrank", "Kühlschrank", "Ofen", "Pfanne", "Topf", "Messer", "Gabel", "Löffel", "Teller",
  "Glas", "Flasche", "Korken", "Dose", "Eimer", "Besen", "Schwamm", "Seife", "Bürste", "Kamm",
  "Schere", "Nadel", "Faden", "Knopf", "Kette", "Ring", "Brille", "Schirm", "Koffer", "Rucksack",
  "Tasche", "Kiste", "Paket", "Brief", "Stempel", "Karte", "Buch", "Zeitung", "Kalender", "Foto",
  // Kleidung
  "Hut", "Mütze", "Helm", "Krone", "Schal", "Handschuh", "Stiefel", "Socke", "Gürtel", "Krawatte",
  "Kleid", "Rock", "Hose", "Jacke", "Mantel", "Pyjama", "Bikini", "Maske", "Perücke", "Uniform",
  // Körper
  "Herz", "Hand", "Fuß", "Auge", "Ohr", "Nase", "Mund", "Zahn", "Zunge", "Bart",
  "Haar", "Knie", "Rücken", "Bauch", "Daumen", "Knochen", "Blut", "Schatten", "Stimme", "Traum",
  // Verkehr & Technik
  "Auto", "Bus", "Zug", "Rad", "Reifen", "Motor", "Bremse", "Ampel", "Brücke", "Tunnel",
  "Straße", "Kreuzung", "Hafen", "Schiff", "Boot", "Anker", "Segel", "Flugzeug", "Rakete", "Satellit",
  "Ballon", "Fallschirm", "Hubschrauber", "Taxi", "Roller", "Kran", "Bagger", "Traktor", "Leiter", "Seil",
  "Batterie", "Kabel", "Stecker", "Akku", "Handy", "Computer", "Maus", "Tastatur", "Bildschirm", "Kamera",
  "Radio", "Antenne", "Roboter", "Laser", "Magnet", "Lupe", "Kompass", "Waage", "Thermometer", "Uhrwerk",
  // Orte & Gebäude
  "Burg", "Turm", "Kirche", "Tempel", "Pyramide", "Palast", "Hütte", "Zelt", "Iglu", "Bahnhof",
  "Flughafen", "Kino", "Theater", "Museum", "Zoo", "Zirkus", "Stadion", "Bank", "Apotheke", "Bäckerei",
  "Kneipe", "Disco", "Hotel", "Krankenhaus", "Gefängnis", "Schule", "Bibliothek", "Markt", "Friedhof", "Garten",
  // Freizeit, Sport, Musik
  "Ball", "Tor", "Netz", "Schläger", "Pokal", "Medaille", "Würfel", "Karte", "Schach", "Puzzle",
  "Drachen", "Schaukel", "Rutsche", "Trampolin", "Ski", "Schlitten", "Surfbrett", "Angel", "Zelt", "Lagerfeuer",
  "Gitarre", "Trommel", "Geige", "Klavier", "Trompete", "Flöte", "Mikrofon", "Konzert", "Party", "Konfetti",
  "Kostüm", "Geschenk", "Feuerwerk", "Karussell", "Achterbahn", "Kegel", "Dart", "Pfeil", "Bogen", "Ziel",
  // Menschen & Figuren
  "König", "Königin", "Prinz", "Ritter", "Pirat", "Cowboy", "Matrose", "Zauberer", "Hexe", "Drache",
  "Riese", "Zwerg", "Engel", "Teufel", "Geist", "Vampir", "Zombie", "Clown", "Koch", "Pilot",
  "Arzt", "Polizist", "Feuerwehr", "Lehrer", "Richter", "Spion", "Detektiv", "Astronaut", "Bauer", "Fischer",
  // Abstraktes, das man sich vorstellen kann
  "Gold", "Silber", "Diamant", "Perle", "Münze", "Schatz", "Rätsel", "Geheimnis", "Witz", "Lüge",
  "Glück", "Pech", "Zufall", "Wette", "Rekord", "Fehler", "Plan", "Spur", "Code", "Signal",
  "Welle", "Takt", "Note", "Linie", "Punkt", "Kreis", "Kreuz", "Pfeil", "Stern", "Herz",
  "Zeit", "Woche", "Nacht", "Morgen", "Winter", "Sommer", "Ferien", "Urlaub", "Feierabend", "Montag",
  // Mehrdeutig (gut für Hinweise)
  "Bank", "Schloss", "Leiter", "Strauß", "Kiefer", "Birne", "Absatz", "Blatt", "Flügel", "Hahn",
  "Mutter", "Pony", "Rock", "Schimmel", "Stift", "Tau", "Zug", "Erde", "Gericht", "Hering",
  "Kater", "Ton", "Läufer", "Bart", "Feder", "Steuer", "Wurzel", "Schnitt", "Raum", "Platte",
  "Bauer", "Dame", "Turm", "Springer", "Fliege", "Lauf", "Linse", "Mine", "Nagel", "Pflaster",
];

// Deduplicated (some words are listed under two themes on purpose).
module.exports = { SW_WORDS: SW_WORDS.filter((w, i) => SW_WORDS.indexOf(w) === i) };
