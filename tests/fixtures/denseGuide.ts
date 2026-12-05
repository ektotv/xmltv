import type { Xmltv, XmltvChannel, XmltvProgramme } from '../../src/types.ts';

const dayMs = 86_400_000;
const firstDay = Date.UTC(2026, 0, 1);

/**
 * Builds a guide where every programme uses most of the elements in the DTD.
 * The output is the same on every run, so benchmark results can be compared.
 */
export function makeDenseGuide(channelCount: number, days: number, programmesPerDay: number): Xmltv {
  const channels: XmltvChannel[] = [];
  const programmes: XmltvProgramme[] = [];
  const durationMs = dayMs / programmesPerDay;

  for (let c = 0; c < channelCount; c++) {
    const id = `channel-${c}.example.tv`;

    channels.push({
      id,
      displayName: [
        { _value: `Channel ${c}`, lang: 'en' },
        { _value: `Kanal ${c}`, lang: 'de' },
      ],
      icon: [{ src: `https://example.tv/logo-${c}.png`, width: 120, height: 60 }],
      url: [{ _value: `https://example.tv/${c}` }, { _value: `https://example.tv/${c}/alt`, system: 'alternate' }],
    });

    for (let d = 0; d < days; d++) {
      for (let p = 0; p < programmesPerDay; p++) {
        const start = firstDay + d * dayMs + p * durationMs;
        const tag = `${c}-${d}-${p}`;

        const programme: XmltvProgramme = {
          channel: id,
          start: new Date(start),
          stop: new Date(start + durationMs),
          title: [
            { _value: `Programme ${tag}`, lang: 'en' },
            { _value: `Sendung ${tag}`, lang: 'de' },
          ],
          subTitle: [{ _value: `Episode ${p}`, lang: 'en' }],
          desc: [
            {
              _value: `Description of programme ${p} on channel ${c}, day ${d}. It has an & and some <characters> that need escaping.`,
              lang: 'en',
            },
          ],
          credits: {
            director: [{ _value: `Director ${c}` }],
            actor: [
              { _value: `Actor ${tag} A`, role: 'Lead' },
              { _value: `Actor ${tag} B`, role: 'Supporting', guest: p % 6 === 0 },
            ],
            producer: [{ _value: `Producer ${c}` }],
          },
          date: new Date(Date.UTC(2026, 0, 1)),
          category: [
            { _value: 'News', lang: 'en' },
            { _value: 'Nachrichten', lang: 'de' },
          ],
          keyword: [{ _value: 'live' }, { _value: `tag-${p % 5}` }],
          language: { _value: 'English', lang: 'en' },
          origLanguage: { _value: 'German', lang: 'de' },
          length: { _value: durationMs / 60_000, units: 'minutes' },
          icon: [{ src: `https://example.tv/prog-${c}-${p}.jpg` }],
          url: [
            { _value: `https://example.tv/programme/${tag}` },
            { _value: `https://imdb.example/${tag}`, system: 'imdb' },
          ],
          country: [{ _value: 'DE' }],
          episodeNum: [
            { system: 'xmltv_ns', _value: `${d}.${p}.0/1` },
            { system: 'onscreen', _value: `S${d + 1}E${p + 1}` },
          ],
          video: { present: true, colour: true, aspect: '16:9', quality: 'HDTV' },
          audio: { present: true, stereo: p % 2 === 0 ? 'stereo' : 'dolby digital' },
          // The writer follows key order, so these stay in the position the DTD gives them
          ...(p % 4 === 0 && { previouslyShown: { start: new Date(start - 7 * dayMs), channel: id } }),
          ...(p % 6 === 0 && { premiere: { _value: 'First showing', lang: 'en' } }),
          ...(p % 8 === 0 && { lastChance: true }),
          ...(p % 7 === 0 && { new: true }),
          subtitles: [{ type: 'teletext', language: { _value: 'English', lang: 'en' } }, { type: 'onscreen' }],
          rating: [{ system: 'VCHIP', value: 'TV-PG' }],
          starRating: [{ system: 'imdb', value: '7.5/10' }],
          review: [{ type: 'text', source: 'Critic Weekly', _value: 'A solid watch.' }],
          image: [{ type: 'poster', size: 3, orient: 'P', _value: `https://example.tv/poster-${tag}.jpg` }],
        };

        programmes.push(programme);
      }
    }
  }

  return { generatorInfoName: 'dense-guide', channels, programmes };
}
