// Built-in pictures for Farbgedächtnis. Every picture is CC0 or public domain
// (source noted per line); files live in the frontend: public/jeo/<id>.webp
// plus <id>-mask.webp (white = the area whose colour is missing).
// Hosts add more in the app, those live in jeo_color_images.
const JEO_COLOR_PHOTOS = [
  // Public Domain, Maggie Jones from London, England: https://commons.wikimedia.org/wiki/File:Bayswater_Road_W2_(5274146732).jpg
  { id: "foto-telefonzelle", name: "Londoner Telefonzelle", hex: "CF3336", src: "jeo/telefonzelle" },
  // CC0, unknown: https://www.rawpixel.com/image/3293435/free-photo-image-yellow-cab-taxi-new-york
  { id: "foto-taxi", name: "New Yorker Taxi", hex: "F1A616", src: "jeo/taxi" },
  // CC0, Bernard Spragg: https://www.flickr.com/photos/88123769@N02/24949606894
  { id: "foto-golden-gate", name: "Golden Gate Bridge", hex: "E04738", src: "jeo/golden-gate" },
  // CC0, unknown: https://www.rawpixel.com/image/5902985/photo-image-background-public-domain-red
  { id: "foto-doppeldecker", name: "Londoner Doppeldeckerbus", hex: "D13345", src: "jeo/doppeldecker" },
  // CC0, unknown: https://www.rawpixel.com/image/8809277/yellow-school-bus
  { id: "foto-schulbus", name: "Amerikanischer Schulbus", hex: "BE8E44", src: "jeo/schulbus" },
  // CC0, unknown: https://www.rawpixel.com/image/6025022/photo-image-public-domain-kids-cute
  { id: "foto-quietscheente", name: "Quietscheentchen", hex: "F2D03F", src: "jeo/quietscheente" },
  // CC0, Pierre Blaché: https://www.flickr.com/photos/141783395@N02/49362991773
  { id: "foto-freiheitsstatue", name: "Freiheitsstatue", hex: "B4DCA7", src: "jeo/freiheitsstatue" },
  // Public Domain, USDAgov: https://commons.wikimedia.org/wiki/File:Agriculture_Research_Service_(ARS)_(8411871215).jpg
  { id: "foto-marienkaefer", name: "Marienkäfer", hex: "DC2E05", src: "jeo/marienkaefer" },
  // Public Domain, Johannes Vermeer: https://commons.wikimedia.org/wiki/File:1665_Girl_with_a_Pearl_Earring.jpg
  { id: "foto-perlenohrring", name: "Das Mädchen mit dem Perlenohrring", hex: "6C849B", src: "jeo/perlenohrring" },
  // Public Domain, Vincent van Gogh: https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg
  { id: "foto-sternennacht", name: "Sternennacht (van Gogh)", hex: "486394", src: "jeo/sternennacht" },
  // Public Domain, Katsushika Hokusai: https://commons.wikimedia.org/wiki/File:Tsunami_by_hokusai_19th_century.jpg
  { id: "foto-grosse-welle", name: "Die große Welle (Hokusai)", hex: "244464", src: "jeo/grosse-welle" },
  // CC0, Miscellaneous contributor: https://commons.wikimedia.org/wiki/File:Closeup_of_a_tennis_ball_(2).jpg
  { id: "foto-tennisball", name: "Tennisball", hex: "D7DD52", src: "jeo/tennisball" },
  // CC0, Ser Amantio di Nicolao: https://commons.wikimedia.org/wiki/File:Traffic_cones_in_the_government_center.jpg
  { id: "foto-leitkegel", name: "Verkehrshütchen", hex: "F4481E", src: "jeo/leitkegel" },
  // CC0, Paul The Writer: https://commons.wikimedia.org/wiki/File:A_Fire_Extinguisher.jpg
  { id: "foto-feuerloescher", name: "Feuerlöscher", hex: "A1314C", src: "jeo/feuerloescher" },
  // CC0, www.Pixel.la Free Stock Photos: https://commons.wikimedia.org/wiki/File:66b17b745bda0ba65297731a66c0ea15_(24326905485).jpg
  { id: "foto-kuerbis", name: "Kürbis", hex: "F78305", src: "jeo/kuerbis" },
  // CC0, Sandra Fauconnier: https://commons.wikimedia.org/wiki/File:Banana_-_Q503.jpg
  { id: "foto-banane", name: "Banane", hex: "EABC5B", src: "jeo/banane" },
  // Public Domain, Michael Hoelzl: https://commons.wikimedia.org/wiki/File:2010_sonnenblume_(Helianthus_annuus).JPG
  { id: "foto-sonnenblume", name: "Sonnenblume", hex: "EAC00E", src: "jeo/sonnenblume" },
  // CC0, Eduardo Sánchez eduardoequis: https://commons.wikimedia.org/wiki/File:Box_of_Strawberries_(Unsplash).jpg
  { id: "foto-erdbeeren", name: "Erdbeeren", hex: "C60806", src: "jeo/erdbeeren" },
  // CC0, Rob Mitchell: https://commons.wikimedia.org/wiki/File:Beans_and_toms_(15849076858).jpg
  { id: "foto-tomaten", name: "Tomaten", hex: "BB1209", src: "jeo/tomaten" },
  // Public Domain, vectorized by: https://commons.wikimedia.org/wiki/File:Zeichen_330.1_-_Autobahn,_StVO_2013.svg
  { id: "foto-autobahn", name: "Autobahn-Schild", hex: "154889", src: "jeo/autobahn" },
  // Public Domain, 2006: ursprüngliche Datei: Andreas 06; 2017: komplett neue und authentisch gesta: https://commons.wikimedia.org/wiki/File:Zeichen_306_-_Vorfahrtstra%C3%9Fe,_StVO_1970.svg
  { id: "foto-vorfahrt", name: "Vorfahrtsschild", hex: "F7BA0B", src: "jeo/vorfahrt" },
  // Public Domain, nach den historischen Vorgaben digital gezeichnet und interpretiert von Mediatus: https://commons.wikimedia.org/wiki/File:Zeichen_206_-_Halt!_Vorfahrt_gew%C3%A4hren!_StVO_1970.svg
  { id: "foto-stoppschild", name: "Stoppschild", hex: "C1121C", src: "jeo/stoppschild" },
  // Public Domain, The original uploader was Augiasstallputzer at German Wikipedia.: https://commons.wikimedia.org/wiki/File:Ort.svg
  { id: "foto-ortsschild", name: "Deutsches Ortsschild", hex: "F0C900", src: "jeo/ortsschild" },
  // Public Domain, unknown: https://commons.wikimedia.org/wiki/File:Ambersweet_oranges.jpg
  { id: "foto-orangen", name: "Orangen", hex: "DE7409", src: "jeo/orangen" },
  // Public Domain, J. Howard Miller: https://commons.wikimedia.org/wiki/File:We_Can_Do_It!_NARA_535413_-_Restoration_2.jpg
  { id: "foto-we-can-do-it", name: "We Can Do It! (Rosie the Riveter)", hex: "E8CA52", src: "jeo/we-can-do-it" },
  // Public Domain, NASA / USGS (see PIA04304 catalog page): https://commons.wikimedia.org/wiki/File:Mars_Valles_Marineris.jpeg
  { id: "foto-mars", name: "Der Mars", hex: "D2AE74", src: "jeo/mars" },
  // Public Domain, NASA: https://commons.wikimedia.org/wiki/File:Neptune_Full.jpg
  { id: "foto-neptun", name: "Der Neptun", hex: "4164F1", src: "jeo/neptun" },
];

module.exports = { JEO_COLOR_PHOTOS };
