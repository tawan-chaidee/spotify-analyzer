import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const demoDir = join(projectRoot, "public/demo");
const artDir = join(demoDir, "art");
const outputPath = join(demoDir, "spotify-demo.json");

await mkdir(artDir, { recursive: true });

const ARTISTS = [
  { id: "demo-artist-laufey", name: "Laufey", initials: "LA", palette: ["#23322d", "#f4e7d3", "#9fd3b8", "#d6a46b"] },
  { id: "demo-artist-clairo", name: "Clairo", initials: "CL", palette: ["#2a3126", "#f2ebd9", "#a3c98d", "#d8b473"] },
  { id: "demo-artist-fazerdaze", name: "Fazerdaze", initials: "FZ", palette: ["#2e2230", "#f5e8f7", "#d39ce3", "#88c2c4"] },
  { id: "demo-artist-girlinred", name: "girl in red", initials: "GR", palette: ["#381c22", "#fce8ec", "#f26d85", "#e8a598"] },
  { id: "demo-artist-phoebe", name: "Phoebe Bridgers", initials: "PB", palette: ["#1b2230", "#e7eef8", "#8eb0e0", "#c28ea8"] },
  { id: "demo-artist-lana", name: "Lana Del Rey", initials: "LD", palette: ["#1f2c38", "#f4ebd9", "#7eb5d6", "#d99b82"] },
  { id: "demo-artist-mitski", name: "Mitski", initials: "MI", palette: ["#2c1d24", "#f5e4ea", "#e27894", "#8b5d76"] },
  { id: "demo-artist-mazzystar", name: "Mazzy Star", initials: "MS", palette: ["#1a1d2e", "#e8e6f5", "#8a92d6", "#c484a8"] },
  { id: "demo-artist-cocteau", name: "Cocteau Twins", initials: "CT", palette: ["#24192b", "#f2e4f7", "#c77dff", "#72efdd"] },
  { id: "demo-artist-sza", name: "SZA", initials: "SZ", palette: ["#182c36", "#e6f2f5", "#4fb3d9", "#7fd4b8"] },
  { id: "demo-artist-doja", name: "Doja Cat", initials: "DC", palette: ["#381924", "#fde6ee", "#ff5c8a", "#f4b942"] },

  { id: "demo-artist-radiohead", name: "Radiohead", initials: "RH", palette: ["#1b242c", "#e8eef2", "#6ea4bf", "#d9826c"] },
  { id: "demo-artist-nirvana", name: "Nirvana", initials: "NV", palette: ["#1d262b", "#f2f0e4", "#e6c229", "#7da0b1"] },
  { id: "demo-artist-deftones", name: "Deftones", initials: "DF", palette: ["#1f1c24", "#f0e8f2", "#b56576", "#6d597a"] },
  { id: "demo-artist-bowie", name: "David Bowie", initials: "DB", palette: ["#1c1d2e", "#f7ecd9", "#e0533c", "#4d9de0"] },
  { id: "demo-artist-nin", name: "Nine Inch Nails", initials: "NI", palette: ["#1c191a", "#f2e6e6", "#d93b3b", "#8a7f80"] },

  { id: "demo-artist-jpeg", name: "JPEGMAFIA", initials: "JP", palette: ["#261d19", "#f8ebe2", "#ff6b35", "#c792ea"] },
  { id: "demo-artist-clipse", name: "Clipse", initials: "CP", palette: ["#20232a", "#eef2f7", "#c4d0e0", "#7c98b3"] },
  { id: "demo-artist-korn", name: "Korn", initials: "KO", palette: ["#26201a", "#f2eadf", "#c97b36", "#8c5346"] },
];

const artistByName = new Map(ARTISTS.map((artist) => [artist.name, artist]));

const TRACKS = [
  ["laufey-from-the-start", "From The Start", "Laufey", "Bewitched", "2023-09-08", 169573, false],
  ["laufey-promise", "Promise", "Laufey", "Bewitched", "2023-09-08", 234386, false],
  ["laufey-falling-behind", "Falling Behind", "Laufey", "Everything I Know About Love", "2022-08-26", 173253, false],
  ["laufey-break-my-heart", "Let You Break My Heart Again", "Laufey", "Let You Break My Heart Again", "2021-08-13", 269706, false],
  ["laufey-valentine", "Valentine", "Laufey", "Everything I Know About Love", "2022-08-26", 168906, false],

  ["clairo-bags", "Bags", "Clairo", "Immunity", "2019-08-02", 260520, false],
  ["clairo-sofia", "Sofia", "Clairo", "Immunity", "2019-08-02", 188386, false],
  ["clairo-sexy-to-someone", "Sexy to Someone", "Clairo", "Charm", "2024-07-12", 207693, false],
  ["clairo-juna", "Juna", "Clairo", "Charm", "2024-07-12", 195146, false],

  ["fazerdaze-lucky-girl", "Lucky Girl", "Fazerdaze", "Morningside", "2017-05-05", 170560, false],
  ["fazerdaze-take-it-slow", "Take It Slow", "Fazerdaze", "Morningside", "2017-05-05", 159840, false],
  ["fazerdaze-bedroom-talks", "Bedroom Talks", "Fazerdaze", "Morningside", "2017-05-05", 206120, false],

  ["girlinred-october", "we fell in love in october", "girl in red", "we fell in love in october", "2018-11-21", 184153, false],
  ["girlinred-girlfriend", "i wanna be your girlfriend", "girl in red", "chapter 1", "2018-09-14", 204506, false],
  ["girlinred-serotonin", "Serotonin", "girl in red", "if i could make it go quiet", "2021-04-30", 182986, true],
  ["girlinred-midnight-love", "midnight love", "girl in red", "if i could make it go quiet", "2021-04-30", 193440, false],

  ["mitski-my-love", "My Love Mine All Mine", "Mitski", "The Land Is Inhospitable and So Are We", "2023-09-15", 137773, false],
  ["mitski-american-girl", "Your Best American Girl", "Mitski", "Puberty 2", "2016-06-17", 212266, false],
  ["mitski-washing-machine", "Washing Machine Heart", "Mitski", "Be the Cowboy", "2018-08-17", 128198, false],
  ["mitski-losing-dogs", "I Bet on Losing Dogs", "Mitski", "Puberty 2", "2016-06-17", 170160, false],
  ["mitski-nobody", "Nobody", "Mitski", "Be the Cowboy", "2018-08-17", 193460, false],

  ["phoebe-motion-sickness", "Motion Sickness", "Phoebe Bridgers", "Stranger in the Alps", "2017-09-22", 229760, false],
  ["phoebe-know-the-end", "I Know The End", "Phoebe Bridgers", "Punisher", "2020-06-18", 344693, true],
  ["phoebe-kyoto", "Kyoto", "Phoebe Bridgers", "Punisher", "2020-06-18", 184524, false],
  ["phoebe-scott-street", "Scott Street", "Phoebe Bridgers", "Stranger in the Alps", "2017-09-22", 305106, false],

  ["lana-cinnamon-girl", "Cinnamon Girl", "Lana Del Rey", "Norman Fucking Rockwell!", "2019-08-30", 300683, false],
  ["lana-sad-girl", "Sad Girl", "Lana Del Rey", "Ultraviolence", "2014-06-13", 317693, false],
  ["lana-video-games", "Video Games", "Lana Del Rey", "Born To Die", "2012-01-27", 281946, false],
  ["lana-mariners", "Mariners Apartment Complex", "Lana Del Rey", "Norman Fucking Rockwell!", "2019-08-30", 247773, true],

  ["sza-snooze", "Snooze", "SZA", "SOS", "2022-12-09", 201800, true],
  ["sza-kill-bill", "Kill Bill", "SZA", "SOS", "2022-12-09", 153946, false],
  ["sza-good-days", "Good Days", "SZA", "SOS", "2022-12-09", 279204, true],

  ["doja-agora-hills", "Agora Hills", "Doja Cat", "Scarlet", "2023-09-22", 265360, true],
  ["doja-paint-the-town", "Paint The Town Red", "Doja Cat", "Scarlet", "2023-09-22", 230480, true],
  ["doja-kiss-me-more", "Kiss Me More", "Doja Cat", "Planet Her", "2021-06-25", 208666, true],

  ["radiohead-no-surprises", "No Surprises", "Radiohead", "OK Computer", "1997-05-21", 229120, false],
  ["radiohead-fake-plastic-trees", "Fake Plastic Trees", "Radiohead", "The Bends", "1995-03-13", 290706, false],
  ["radiohead-let-down", "Let Down", "Radiohead", "OK Computer", "1997-05-21", 299560, false],
  ["radiohead-weird-fishes", "Weird Fishes/Arpeggi", "Radiohead", "In Rainbows", "2007-10-10", 318186, false],

  ["nirvana-all-apologies", "All Apologies", "Nirvana", "In Utero", "1993-09-21", 233266, false],
  ["nirvana-drain-you", "Drain You", "Nirvana", "Nevermind", "1991-09-24", 223933, false],
  ["nirvana-heart-shaped-box", "Heart-Shaped Box", "Nirvana", "In Utero", "1993-09-21", 281160, false],

  ["bowie-heroes", "Heroes", "David Bowie", "\"Heroes\"", "1977-10-14", 371413, false],
  ["bowie-afraid-of-americans", "I'm Afraid of Americans", "David Bowie", "Earthling", "1997-02-03", 300160, false],

  ["nin-every-day", "Every Day Is Exactly The Same", "Nine Inch Nails", "With Teeth", "2005-05-03", 295400, false],
  ["nin-head-like-a-hole", "Head Like a Hole", "Nine Inch Nails", "Pretty Hate Machine", "1989-10-20", 299160, false],
  ["nin-closer", "Closer", "Nine Inch Nails", "The Downward Spiral", "1994-03-08", 373226, true],
  ["nin-hurt", "Hurt", "Nine Inch Nails", "The Downward Spiral", "1994-03-08", 373840, false],

  ["jpeg-1539-calvert", "1539 N. Calvert", "JPEGMAFIA", "Veteran", "2018-01-19", 157400, true],
  ["jpeg-hazard-duty", "HAZARD DUTY PAY!", "JPEGMAFIA", "LP!", "2021-10-22", 154600, true],
  ["jpeg-sin-miedo", "SIN MIEDO", "JPEGMAFIA", "I LAY DOWN MY LIFE FOR YOU", "2024-08-01", 167240, true],

  ["clipse-grindin", "Grindin'", "Clipse", "Lord Willin'", "2002-08-20", 264773, true],
  ["clipse-mr-me-too", "Mr. Me Too", "Clipse", "Hell Hath No Fury", "2006-11-28", 221933, true],

  ["korn-freak-on-a-leash", "Freak on a Leash", "Korn", "Follow the Leader", "1998-08-18", 255733, true],
  ["korn-blind", "Blind", "Korn", "Korn", "1994-10-11", 258666, true],

  ["deftones-be-quiet", "Be Quiet and Drive (Far Away)", "Deftones", "Around the Fur", "1997-10-28", 308293, false],
  ["deftones-change", "Change (In the House of Flies)", "Deftones", "White Pony", "2000-06-20", 300973, false],
  ["deftones-sextape", "Sextape", "Deftones", "Diamond Eyes", "2010-05-04", 241520, false],

  ["mazzystar-fade-into-you", "Fade Into You", "Mazzy Star", "So Tonight That I Might See", "1993-10-05", 295600, false],
  ["mazzystar-blue-light", "Blue Light", "Mazzy Star", "So Tonight That I Might See", "1993-10-05", 310200, false],
  ["mazzystar-bridge", "Look On Down From The Bridge", "Mazzy Star", "Among My Swan", "1996-10-29", 287506, false],
  ["mazzystar-halah", "Halah", "Mazzy Star", "She Hangs Brightly", "1990-05-21", 196440, false],

  ["cocteau-cherry", "Cherry-coloured Funk", "Cocteau Twins", "Heaven or Las Vegas", "1990-09-17", 192426, false],
];

const LONG_TERM_TRACKS = [
  "laufey-from-the-start",
  "clairo-bags",
  "fazerdaze-lucky-girl",
  "girlinred-october",
  "laufey-promise",
  "lana-cinnamon-girl",
  "phoebe-motion-sickness",
  "mitski-my-love",
  "clairo-sofia",
  "girlinred-girlfriend",
  "fazerdaze-bedroom-talks",
  "laufey-valentine",
  "clairo-juna",
  "sza-snooze",
  "phoebe-scott-street",
  "lana-video-games",
  "mitski-nobody",
  "doja-agora-hills",
  "bowie-heroes",
  "girlinred-midnight-love",
  "laufey-break-my-heart",
  "clairo-sexy-to-someone",
  "lana-mariners",
  "sza-good-days",
  "doja-kiss-me-more",
  "phoebe-kyoto",
  "mitski-washing-machine",
  "fazerdaze-take-it-slow",
  "laufey-falling-behind",
  "girlinred-serotonin",
  "mazzystar-fade-into-you",
  "cocteau-cherry",
  "mitski-american-girl",
  "phoebe-know-the-end",
  "lana-sad-girl",
];

const MEDIUM_TERM_TRACKS = [
  "radiohead-no-surprises",
  "mitski-american-girl",
  "phoebe-know-the-end",
  "sza-kill-bill",
  "mitski-washing-machine",
  "lana-sad-girl",
  "phoebe-motion-sickness",
  "laufey-from-the-start",
  "radiohead-fake-plastic-trees",
  "nirvana-all-apologies",
  "girlinred-serotonin",
  "laufey-break-my-heart",
  "radiohead-let-down",
  "mitski-losing-dogs",
  "clairo-sexy-to-someone",
  "fazerdaze-take-it-slow",
  "nin-every-day",
  "lana-mariners",
  "nirvana-heart-shaped-box",
  "girlinred-midnight-love",
  "sza-snooze",
  "doja-paint-the-town",
  "radiohead-weird-fishes",
  "laufey-falling-behind",
  "mitski-nobody",
  "phoebe-scott-street",
  "nin-hurt",
  "clairo-bags",
  "fazerdaze-bedroom-talks",
  "lana-cinnamon-girl",
  "bowie-heroes",
  "girlinred-october",
  "nirvana-drain-you",
  "sza-good-days",
  "laufey-promise",
  "doja-agora-hills",
  "phoebe-kyoto",
  "deftones-sextape",
  "mazzystar-fade-into-you",
];

const SHORT_TERM_TRACKS = [
  "nin-every-day",
  "radiohead-no-surprises",
  "mitski-losing-dogs",
  "jpeg-1539-calvert",
  "laufey-falling-behind",
  "clipse-grindin",
  "deftones-be-quiet",
  "korn-freak-on-a-leash",
  "bowie-afraid-of-americans",
  "phoebe-kyoto",
  "nirvana-drain-you",
  "deftones-change",
  "sza-kill-bill",
  "radiohead-let-down",
  "doja-paint-the-town",
  "nin-head-like-a-hole",
  "girlinred-serotonin",
  "jpeg-hazard-duty",
  "clipse-mr-me-too",
  "korn-blind",
  "fazerdaze-bedroom-talks",
  "nin-closer",
  "mitski-american-girl",
  "jpeg-sin-miedo",
  "radiohead-fake-plastic-trees",
  "nirvana-heart-shaped-box",
  "phoebe-know-the-end",
  "nin-hurt",
  "lana-sad-girl",
  "mitski-washing-machine",
  "laufey-break-my-heart",
  "clairo-sexy-to-someone",
  "radiohead-weird-fishes",
  "sza-good-days",
  "nirvana-all-apologies",
  "doja-agora-hills",
  "bowie-heroes",
  "girlinred-girlfriend",
];

const ARTIST_ORDER = {
  long_term: [
    "Laufey",
    "Clairo",
    "Fazerdaze",
    "girl in red",
    "Phoebe Bridgers",
    "Lana Del Rey",
    "Mitski",
    "Mazzy Star",
    "SZA",
    "Doja Cat",
    "Cocteau Twins",
    "David Bowie",
  ],
  medium_term: [
    "Radiohead",
    "Mitski",
    "Phoebe Bridgers",
    "SZA",
    "Lana Del Rey",
    "girl in red",
    "Nirvana",
    "Laufey",
    "Nine Inch Nails",
    "Deftones",
    "Clairo",
    "Fazerdaze",
    "Mazzy Star",
    "Doja Cat",
    "David Bowie",
  ],
  short_term: [
    "Nine Inch Nails",
    "Radiohead",
    "Mitski",
    "JPEGMAFIA",
    "Clipse",
    "Deftones",
    "Korn",
    "David Bowie",
    "Laufey",
    "Nirvana",
    "Phoebe Bridgers",
    "SZA",
    "Doja Cat",
    "girl in red",
    "Fazerdaze",
    "Clairo",
    "Lana Del Rey",
  ],
};

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function wrapTitle(value, width = 16, maxLines = 3) {
  const words = value.toUpperCase().split(/\s+/);
  const lines = [];
  for (const word of words) {
    const current = lines.at(-1);
    if (!current || `${current} ${word}`.length > width) {
      lines.push(word);
    } else {
      lines[lines.length - 1] = `${current} ${word}`;
    }
    if (lines.length === maxLines) break;
  }
  return lines;
}

function artistSvg(artist) {
  const [bg, ink, accent, secondary] = artist.palette;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
  <rect width="640" height="640" fill="${bg}"/>
  <circle cx="500" cy="140" r="210" fill="${accent}" opacity=".22"/>
  <circle cx="150" cy="510" r="160" fill="${secondary}" opacity=".16"/>
  <text x="54" y="555" fill="${ink}" font-family="Arial, sans-serif" font-size="96" font-weight="800" letter-spacing="-2">${escapeXml(artist.initials)}</text>
</svg>
`;
}

function albumSvg(albumName, artist, number) {
  const [bg, ink, accent, secondary] = artist.palette;
  const variant = number % 4;
  const shapes = [];
  if (variant === 0) {
    shapes.push(
      `<circle cx="475" cy="175" r="215" fill="${accent}" opacity=".28"/>`,
      `<circle cx="475" cy="175" r="118" fill="${bg}"/>`,
      `<circle cx="475" cy="175" r="52" fill="${secondary}" opacity=".75"/>`,
    );
  } else if (variant === 1) {
    shapes.push(
      `<path d="M290 0 L640 0 L640 350 Z" fill="${accent}" opacity=".26"/>`,
      `<rect x="380" y="72" width="180" height="180" rx="90" fill="${secondary}" opacity=".45"/>`,
    );
  } else if (variant === 2) {
    shapes.push(
      `<path d="M0 490 C160 390 270 610 420 470 S600 360 660 440" fill="none" stroke="${accent}" stroke-width="54" opacity=".32"/>`,
      `<circle cx="515" cy="145" r="95" fill="${secondary}" opacity=".35"/>`,
    );
  } else {
    shapes.push(
      `<rect x="335" y="42" width="260" height="260" rx="28" fill="${accent}" opacity=".24"/>`,
      `<circle cx="465" cy="172" r="76" fill="${secondary}" opacity=".45"/>`,
    );
  }

  const lines = wrapTitle(albumName);
  const titleMarkup = lines
    .map(
      (line, index) =>
        `<tspan x="46" dy="${index === 0 ? 0 : 60}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
  <rect width="640" height="640" fill="${bg}"/>
  ${shapes.join("\n  ")}
  <rect x="24" y="24" width="592" height="592" rx="18" fill="none" stroke="${ink}" stroke-opacity=".22" stroke-width="4"/>
  <text x="46" y="76" fill="${accent}" font-family="Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="4">DEMO · ${escapeXml(artist.initials)}</text>
  <text x="46" y="400" fill="${ink}" font-family="Georgia, serif" font-size="50" font-weight="700">${titleMarkup}</text>
  <text x="48" y="588" fill="${ink}" fill-opacity=".8" font-family="Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="2">${escapeXml(artist.name.toUpperCase())}</text>
</svg>
`;
}

const artistDtoByName = new Map();
const expectedFiles = new Set();

for (let i = 0; i < ARTISTS.length; i += 1) {
  const artist = ARTISTS[i];
  const filename = `artist-${String(i + 1).padStart(2, "0")}.svg`;
  expectedFiles.add(filename);
  await writeFile(join(artDir, filename), artistSvg(artist), "utf8");

  const imageUrl = `demo/art/${filename}`;
  artistDtoByName.set(artist.name, {
    external_urls: { spotify: `https://open.spotify.com/artist/${artist.id}` },
    id: artist.id,
    images: [{ height: 640, url: imageUrl, width: 640 }],
    name: artist.name,
    type: "artist",
    uri: `spotify:artist:${artist.id}`,
  });
}

const albums = new Map();
const trackDtoBySlug = new Map();

for (const [slug, title, artistName, albumName, releaseDate, durationMs, explicit] of TRACKS) {
  const artist = artistByName.get(artistName);
  if (!artist) throw new Error(`Unknown artist: ${artistName}`);

  const albumKey = `${artistName}::${albumName}`;
  if (!albums.has(albumKey)) {
    const number = albums.size + 1;
    const filename = `album-${String(number).padStart(2, "0")}.svg`;
    expectedFiles.add(filename);
    await writeFile(join(artDir, filename), albumSvg(albumName, artist, number), "utf8");
    const albumId = `demo-album-${String(number).padStart(2, "0")}`;
    const coverUrl = `demo/art/${filename}`;
    albums.set(albumKey, {
      external_urls: { spotify: `https://open.spotify.com/album/${albumId}` },
      id: albumId,
      images: [
        { height: 640, url: coverUrl, width: 640 },
        { height: 300, url: coverUrl, width: 300 },
        { height: 64, url: coverUrl, width: 64 },
      ],
      name: albumName,
      release_date: releaseDate,
      type: "album",
      uri: `spotify:album:${albumId}`,
    });
  }

  trackDtoBySlug.set(slug, {
    album: albums.get(albumKey),
    artists: [artistDtoByName.get(artistName)],
    duration_ms: durationMs,
    explicit,
    external_urls: { spotify: `https://open.spotify.com/track/demo-${slug}` },
    id: `demo-${slug}`,
    name: title,
    type: "track",
    uri: `spotify:track:demo-${slug}`,
  });
}

function buildTrackList(slugs) {
  const unique = new Set(slugs);
  if (unique.size !== slugs.length) {
    throw new Error(`Duplicate track slug found in list of length ${slugs.length}`);
  }
  return slugs.map((slug) => {
    const dto = trackDtoBySlug.get(slug);
    if (!dto) throw new Error(`Unknown track slug: ${slug}`);
    return dto;
  });
}

function buildArtistList(names) {
  return names.map((name) => {
    const dto = artistDtoByName.get(name);
    if (!dto) throw new Error(`Unknown artist name: ${name}`);
    return dto;
  });
}

const playlists = [
  {
    id: "demo-playlist-distortion",
    name: "Grunge & Nu-Mental",
    description: "Grunge, nu-metal, and heavy shoegaze riffs for late-night commutes.",
    owner: { id: "demo-user", display_name: "Demo Listener" },
    public: true,
    collaborative: false,
    external_urls: { spotify: "https://open.spotify.com/playlist/demo-playlist-distortion" },
    images: [trackDtoBySlug.get("deftones-be-quiet").album.images[0]],
    track_ids: [
      "deftones-be-quiet",
      "nirvana-drain-you",
      "radiohead-no-surprises",
      "korn-freak-on-a-leash",
      "deftones-change",
      "nin-every-day",
      "nirvana-heart-shaped-box",
      "radiohead-let-down",
      "korn-blind",
      "deftones-sextape",
      "nirvana-all-apologies",
      "nin-head-like-a-hole",
    ].map((slug) => `demo-${slug}`),
  },
  {
    id: "demo-playlist-jasmine",
    name: "Monday Jasmine Tea",
    description: "Soft jazz-pop, bedroom indie, and gentle yearning for slow mornings.",
    owner: { id: "demo-user", display_name: "Demo Listener" },
    public: true,
    collaborative: false,
    external_urls: { spotify: "https://open.spotify.com/playlist/demo-playlist-jasmine" },
    images: [trackDtoBySlug.get("laufey-falling-behind").album.images[0]],
    track_ids: [
      "laufey-from-the-start",
      "laufey-falling-behind",
      "phoebe-scott-street",
      "phoebe-motion-sickness",
      "mitski-losing-dogs",
      "mitski-nobody",
      "mitski-washing-machine",
      "laufey-promise",
      "phoebe-know-the-end",
      "clairo-sofia",
      "clairo-bags",
      "mitski-my-love",
    ].map((slug) => `demo-${slug}`),
  },
  {
    id: "demo-playlist-dreampop",
    name: "Dreamy Poppy",
    description: "Hazy guitars, reverb-soaked vocals, and nocturnal slow-fade classics.",
    owner: { id: "demo-user", display_name: "Demo Listener" },
    public: false,
    collaborative: false,
    external_urls: { spotify: "https://open.spotify.com/playlist/demo-playlist-dreampop" },
    images: [trackDtoBySlug.get("mazzystar-fade-into-you").album.images[0]],
    track_ids: [
      "mazzystar-fade-into-you",
      "mazzystar-blue-light",
      "cocteau-cherry",
      "fazerdaze-lucky-girl",
      "mitski-my-love",
      "clairo-sexy-to-someone",
      "fazerdaze-bedroom-talks",
      "mazzystar-bridge",
      "lana-cinnamon-girl",
      "mazzystar-halah",
    ].map((slug) => `demo-${slug}`),
  },
].map((playlist) => ({
  ...playlist,
  items: { total: playlist.track_ids.length },
  tracks: { total: playlist.track_ids.length },
}));

const fixture = {
  tracks: {
    short_term: { items: buildTrackList(SHORT_TERM_TRACKS) },
    medium_term: { items: buildTrackList(MEDIUM_TERM_TRACKS) },
    long_term: { items: buildTrackList(LONG_TERM_TRACKS) },
  },
  artists: {
    short_term: { items: buildArtistList(ARTIST_ORDER.short_term) },
    medium_term: { items: buildArtistList(ARTIST_ORDER.medium_term) },
    long_term: { items: buildArtistList(ARTIST_ORDER.long_term) },
  },
  playlists: {
    current_user_id: "demo-user",
    items: playlists,
  },
};

for (const filename of await readdir(artDir)) {
  if (filename.endsWith(".svg") && !expectedFiles.has(filename)) {
    await unlink(join(artDir, filename));
  }
}

await writeFile(outputPath, `${JSON.stringify(fixture, null, 2)}\n`, "utf8");
console.log(
  `Generated demo fixture (${TRACKS.length} track pool, ${ARTISTS.length} artists, ${albums.size} albums, ${playlists.length} playlists; 1y=${LONG_TERM_TRACKS.length}, 6m=${MEDIUM_TERM_TRACKS.length}, 4w=${SHORT_TERM_TRACKS.length})`,
);
