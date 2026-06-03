// Episode presets. Each preset maps episode number → title.
// Sourced from TheTVDB / epguides.com for Mr. Magoo (1960), Season 1.
//
// DVD disc mapping:
//   Disc 1 = chapters 1-70  → S01E001-S01E070
//   Disc 2 = chapters 1-60  → S01E071-S01E130

const PRESETS = {
  mr_magoo_1960: {
    label: "Mr. Magoo (1960) — 130 episodes",
    showName: "Mr. Magoo",
    season: 1,
    // index 0 = episode 1
    titles: [
      "Military Magoo",
      "Magoo's Bear",
      "Mis-Guided Missile",
      "Requiem for a Bull",
      "Base on Bawls",
      "Magoo Gets His Man",
      "Thin Skinned Divers",
      "Martian Magoo",
      "Pet Sitters",
      "Robinson Crusoe Magoo",
      "Rassle Hassle",
      "Fish 'n Tricks",
      "Beatnik Magoo",
      "Masquerader Magoo",
      "Top the Music",
      "Eagle Eye Magoo",
      "Fox Pass",
      "The Billionaire",
      "Lost Vegas",
      "Mother's Cooking",
      "Saddle Battle",
      "Mother's Little Helper",
      "Double Trouble Double Trouble",
      "Top Pro Magoo",
      "Bring 'Em Back Waldo",
      "Trees a Crowd",
      "Beau Jest",
      "Shotgun Magoo",
      "This is the Life",
      "The Real McGoys",
      "Night Club Magoo",
      "Sing Sing Fling",
      "South Pacific Potluck",
      "From Here to Fraternity",
      "A Day at the Beach",
      "High and Flighty",
      "The Vacuum Caper",
      "The Reunion",
      "Go West Magoo",
      "People are a Scream",
      "Insomniac Magoo",
      "Magoo's Buggy",
      "Hermits Hideaway",
      "High Spy Magoo",
      "Soft Shoe Magoo",
      "Cuckoo Magoo",
      "Fuel in the Sun",
      "Indoor Outing",
      "Life Can Be Miserable",
      "Who's Lion",
      "Magoo's Icebox",
      "Lady in Black",
      "Foot Loose Moose",
      "Riding Hood Magoo",
      "Record Breakers",
      "Marshal Magoo",
      "Foxy Magoo",
      "Hamlet on Rye",
      "Tycoonland",
      "Night Fright",
      "Ten Strike Magoo",
      "Food Feud",
      "Angler Magoo",
      "Magoo's Jackpot",
      "Magoo's Pets",
      "Magoo's Birthday Cake",
      "Marco Magoo",
      "Three Ring Magoo",
      "Campaigner Magoo",
      "Magoo's Last Stand",
      "Fire Chief Magoo",
      "Dangerous Dan Magoo",
      "Maestro Magoo",
      "S'No Ball Magoo",
      "Safety Magoo",
      "Chug Chug Magoo",
      "Slim Trim Magoo",
      "Magoo's Houseboy",
      "Magoo's Vacuum Cleaner",
      "Magoo's Dog",
      "Goo Goo Magoo",
      "Prince Charming Magoo",
      "Magoo's Goal-Post",
      "Gasser Magoo",
      "Magoo's Caesar Solid",
      "Buffalo Magoo",
      "Cupid Magoo",
      "Hunter Magoo",
      "Goldilocks Magoo",
      "Magoo's Hamster",
      "Gangbuster Magoo",
      "Magoo and Cholly",
      "Magoo's Safari Tale",
      "Magoo's TV Set",
      "Magoo's Gnu",
      "King Tut Magoo",
      "Perils of Magoo",
      "Speedway Magoo",
      "Teenage Magoo",
      "Fixit Magoo",
      "Hula Magoo",
      "Composer Magoo",
      "Short Order Magoo",
      "Magoo Goes Shopping",
      "Magoo at Blithering Heights",
      "Robin Hood Magoo",
      "Green Thumb Magoo",
      "Lionhearted Magoo",
      "Magoo Meets Frankenstein",
      "Magoo and the Beanstalk",
      "Magoo's Western Exposure",
      "First Aid Magoo",
      "Magoo's Gorilla Friend",
      "Bar-B-Q Magoo",
      "Magoo Meets McBoing Boing",
      "Buccaneer Magoo",
      "Magoo's Dutch Treat",
      "Decorator Magoo",
      "Cast Iron Magoo",
      "Magoo's Surprise Party",
      "Piggy Bank Magoo",
      "Yachtsman Magoo",
      "Magoo's Roof Goof",
      "Digger Magoo",
      "Magoo and the Medium",
      "Skipper Magoo",
      "Cyrano Magoo",
      "Private Eye Magoo",
      "Magoo's Zoo Story",
      "Muscles Magoo",
    ],
  },
};

/**
 * Parse a CSV string of the form:
 *   episode_number,Episode Title
 *   1,Pilot
 *   2,Second Episode
 * Returns a Map<number, string>.
 */
function parseEpisodeCsv(text) {
  const map = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const comma = line.indexOf(',');
    if (comma === -1) continue;
    const num   = parseInt(line.slice(0, comma).trim(), 10);
    const title = line.slice(comma + 1).trim().replace(/^["']|["']$/g, '');
    if (!isNaN(num) && title) map.set(num, title);
  }
  return map;
}
