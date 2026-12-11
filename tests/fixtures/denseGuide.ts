import type { Xmltv, XmltvChannel, XmltvProgramme } from '../../src/types.ts';

/**
 * Builds a large guide for the benchmarks, where most programmes use most of the
 * elements in the DTD. Keys are added in DTD order, and the guide is the same on
 * every run so that results can be compared.
 */

const shows = [
  { name: 'Harbour Lights', genre: 'Drama', cast: ['Imogen Hart', 'Dev Malhotra', 'Aoife Brennan'] },
  { name: 'The Allotment Year', genre: 'Gardening', cast: ['Walter Finch'] },
  { name: 'Night Shift', genre: 'Crime', cast: ['Kofi Mensah', 'Lena Novak'] },
  { name: 'Quiz & Chips', genre: 'Game show', cast: ['Sam Okafor', 'Priya Nair'] },
  { name: 'Coastline <Live>', genre: 'Documentary', cast: ['Marta Lindqvist'] },
  { name: 'Small Hours News', genre: 'News', cast: ['Jo Whitfield', 'Tariq Aziz'] },
  { name: 'Kitchen Table', genre: 'Cooking', cast: ['Bea Castillo'] },
];

const ratings = ['U', 'PG', '12', '15'];
const aspects = ['16:9', '4:3'];
const hourMs = 3_600_000;
const guideStart = Date.UTC(2025, 8, 1);

// A small generator of repeatable numbers, so the guide needs no random source
function sequence(seed: number) {
  let state = seed;

  return (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

function makeChannel(number: number): XmltvChannel {
  return {
    id: `ch${number}.guide.test`,
    displayName: [{ value: `Test Channel ${number}`, lang: 'en' }, { value: `TC${number}` }],
    icon: [{ src: `https://guide.test/channels/${number}/logo.svg`, width: 256, height: 256 }],
    url: [{ value: `https://guide.test/channels/${number}`, system: 'web' }],
  };
}

function makeProgramme(channel: XmltvChannel, slot: number, slotMs: number, pick: (limit: number) => number) {
  const show = shows[pick(shows.length)];
  const season = 1 + pick(6);
  const episode = 1 + pick(22);
  const starts = guideStart + slot * slotMs;
  const slug = `${channel.id}/${slot}`;

  const programme: XmltvProgramme = {
    start: new Date(starts),
    stop: new Date(starts + slotMs),
    channel: channel.id,
    title: [{ value: show.name, lang: 'en' }],
    subTitle: [{ value: `Series ${season}, episode ${episode}`, lang: 'en' }],
    desc: [
      {
        value: `${show.name} returns for series ${season}. Episode ${episode} asks who is right & who is wrong, and whether 2 > 1 after all.`,
        lang: 'en',
      },
      { value: `Saison ${season}, épisode ${episode} de ${show.name}.`, lang: 'fr' },
    ],
    credits: {
      director: [{ value: `Director of ${show.name}` }],
      actor: show.cast.map((name, index) => ({ value: name, role: `Role ${index + 1}`, guest: index > 1 })),
      writer: [{ value: 'Robin Ashby' }, { value: 'Niamh Doyle' }],
      presenter: [{ value: show.cast[0], url: [{ value: `https://guide.test/people/${pick(500)}` }] }],
    },
    date: new Date(Date.UTC(2019 + season, 0, 1)),
    category: [{ value: show.genre, lang: 'en' }, { value: pick(2) === 0 ? 'Series' : 'Special' }],
    keyword: [{ value: show.genre.toLowerCase() }, { value: `series-${season}` }, { value: 'repeat' }],
    language: { value: 'English' },
    origLanguage: { value: 'French', lang: 'en' },
    length: { value: slotMs / 60_000, units: 'minutes' },
    icon: [{ src: `https://guide.test/art/${slug}.webp`, width: 640, height: 360 }],
    url: [{ value: `https://guide.test/watch/${slug}?from=guide&autoplay=1` }],
    country: [{ value: 'GB' }, { value: 'IE' }],
    episodeNum: [
      { value: `${season - 1}.${episode - 1}.`, system: 'xmltv_ns' },
      { value: `S${season}E${episode}`, system: 'onscreen' },
    ],
    video: { present: true, colour: pick(10) !== 0, aspect: aspects[pick(aspects.length)], quality: 'HDTV' },
    audio: { present: true, stereo: pick(3) === 0 ? 'surround' : 'stereo' },
  };

  // The next three are optional in real guides, so only some programmes have them
  if (pick(5) === 0) {
    programme.previouslyShown = { start: new Date(starts - 24 * hourMs), channel: channel.id };
  }
  if (pick(9) === 0) {
    programme.premiere = pick(2) === 0 ? true : { value: 'First time on television', lang: 'en' };
  }
  if (pick(6) === 0) {
    programme.new = true;
  }

  programme.subtitles = [{ type: 'teletext', language: { value: 'English' } }, { type: 'deaf-signed' }];
  programme.rating = [{ value: ratings[pick(ratings.length)], system: 'BBFC' }];
  programme.starRating = [{ value: `${1 + pick(5)}/5`, system: 'guide.test' }];
  programme.review = [{ value: 'Worth staying up for.', type: 'text', source: 'The Listings Desk', lang: 'en' }];
  programme.image = [
    { value: `https://guide.test/art/${slug}-poster.webp`, type: 'poster', size: 3, orient: 'P' },
    { value: `https://guide.test/art/${slug}-still.webp`, type: 'still', size: 2, orient: 'L' },
  ];

  return programme;
}

/**
 * @param channelCount How many channels the guide has
 * @param days How many days of programmes each channel has
 * @param programmesPerDay How many programmes of equal length fill each day
 */
export function makeDenseGuide(channelCount: number, days: number, programmesPerDay: number): Xmltv {
  const pick = sequence(20250901);
  const slotMs = (24 * hourMs) / programmesPerDay;
  const channels: XmltvChannel[] = [];
  const programmes: XmltvProgramme[] = [];

  for (let number = 1; number <= channelCount; number++) {
    const channel = makeChannel(number);
    channels.push(channel);

    for (let slot = 0; slot < days * programmesPerDay; slot++) {
      programmes.push(makeProgramme(channel, slot, slotMs, pick));
    }
  }

  return { sourceInfoName: 'guide.test', generatorInfoName: 'dense-guide', channels, programmes };
}
