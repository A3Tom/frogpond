/**
 * An intentionally small, offline-first photo provider for the proof of concept.
 * Add licensed photographs here, or replace getDailyPhoto with an API adapter.
 * Keep the metadata paired with the actual image; never infer its location.
 * Full provenance and image-download URLs: public/backgrounds/CREDITS.md.
 */
export interface BackgroundPhoto {
  id: string
  title: string
  location: string
  country: string
  description: string
  photographer: string
  sourceUrl: string
  imageUrl: string
  creditUrl: string
  license: string
  coordinates?: { lat: number; lng: number }
}

export const backgroundPhotos: readonly BackgroundPhoto[] = [
  {
    id: 'tuscany',
    title: 'A Tuscan morning',
    location: 'Tuscany',
    country: 'Italy',
    description: 'Warm morning light falls across rolling fields and cypress trees in the Tuscan countryside.',
    photographer: 'Grigory Mikhaylov',
    sourceUrl: 'https://unsplash.com/photos/AsFcUp-6Wro',
    imageUrl: 'backgrounds/tuscany.jpg',
    creditUrl: 'https://unsplash.com/@grixate',
    license: 'Unsplash License',
  },
  {
    id: 'braies',
    title: 'Stillness in the Dolomites',
    location: 'Lago di Braies',
    country: 'Italy',
    description: 'An alpine lake beneath the pale peaks of the Dolomites, photographed near Braies in South Tyrol.',
    photographer: 'Luca Bravo',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lago_di_Braies,_Braies,_Italy_(Unsplash_HK-lMcoBnMM).jpg',
    imageUrl: 'backgrounds/braies.jpg',
    creditUrl: 'https://unsplash.com/@lucabravo',
    license: 'CC0 1.0',
    coordinates: { lat: 46.694873, lng: 12.085982 },
  },
  {
    id: 'yosemite',
    title: 'Valley View',
    location: 'Yosemite Valley',
    country: 'United States',
    description: 'Granite cliffs and forest frame the water at Valley View in Yosemite National Park.',
    photographer: 'jms',
    sourceUrl: 'https://unsplash.com/photos/YIgNXfXwYFU',
    imageUrl: 'backgrounds/yosemite.jpg',
    creditUrl: 'https://unsplash.com/@jmsdono',
    license: 'Unsplash License',
  },
  {
    id: 'walvis-bay',
    title: 'Where the dunes begin',
    location: 'Walvis Bay',
    country: 'Namibia',
    description: 'Light and shadow trace the sand dunes south of Walvis Bay on Namibia’s Atlantic coast.',
    photographer: 'Colin Watts',
    sourceUrl: 'https://unsplash.com/photos/r3wH8lliUxs',
    imageUrl: 'backgrounds/walvis-bay.jpg',
    creditUrl: 'https://unsplash.com/@colinwatts',
    license: 'Unsplash License',
  },
  {
    id: 'inverness',
    title: 'A Highland pause',
    location: 'Inverness, Scotland',
    country: 'United Kingdom',
    description: 'Green slopes, quiet water and a cloud-filled sky in a Scottish landscape photographed near Inverness.',
    photographer: 'Emilie CRƧƧRD',
    sourceUrl: 'https://unsplash.com/photos/93IsjaSDBI0',
    imageUrl: 'backgrounds/inverness.jpg',
    creditUrl: 'https://unsplash.com/@emilie_crssrd',
    license: 'Unsplash License',
  },
  {
    id: 'san-valentino',
    title: 'The last light',
    location: 'San Valentino',
    country: 'Italy',
    description: 'Low sunlight catches the mountain ridges above a winter forest in San Valentino.',
    photographer: 'Luca Bravo',
    sourceUrl: 'https://unsplash.com/photos/1RqXSxGfb0M',
    imageUrl: 'backgrounds/san-valentino.jpg',
    creditUrl: 'https://unsplash.com/@lucabravo',
    license: 'Unsplash License',
  },
  {
    id: 'landmannalaugar',
    title: 'Mountains in colour',
    location: 'Landmannalaugar',
    country: 'Iceland',
    description: 'An elevated view of the colourful mountain landscape at Landmannalaugar in Iceland’s highlands.',
    photographer: 'Alexander Sinn',
    sourceUrl: 'https://unsplash.com/photos/bBucmsH9LBc',
    imageUrl: 'backgrounds/landmannalaugar.jpg',
    creditUrl: 'https://unsplash.com/@swimstaralex',
    license: 'Unsplash License',
  },
  {
    id: 'iceland-road',
    title: 'The long way round',
    location: 'Ring Road',
    country: 'Iceland',
    description: 'A winding stretch of Iceland’s Ring Road between mountains and the sea, photographed after crossing a lava field.',
    photographer: 'Liz Furze',
    sourceUrl: 'https://unsplash.com/photos/psHZcSXpuRc',
    imageUrl: 'backgrounds/iceland-road.jpg',
    creditUrl: 'https://unsplash.com/@lizfuh',
    license: 'Unsplash License',
  },
  {
    id: 'mam-tor',
    title: 'Green folds of the Peaks',
    location: 'Mam Tor, Hope Valley',
    country: 'United Kingdom',
    description: 'Soft light traces the green hills and limestone slopes around Winnats Pass, seen from Mam Tor in the Peak District.',
    photographer: 'Ian Cylkowski',
    sourceUrl: 'https://unsplash.com/photos/LtzvpgEfnGM',
    imageUrl: 'backgrounds/mam-tor.jpg',
    creditUrl: 'https://unsplash.com/@iancylkowskiphotography',
    license: 'Unsplash License',
  },
  {
    id: 'lake-bled',
    title: 'First light on the lake',
    location: 'Lake Bled',
    country: 'Slovenia',
    description: 'Sunrise lights the island church and surrounding hills, reflected in the still water of Lake Bled.',
    photographer: 'Adam Thomas',
    sourceUrl: 'https://unsplash.com/photos/uyQ5dXQq4sE',
    imageUrl: 'backgrounds/lake-bled.jpg',
    creditUrl: 'https://unsplash.com/@adamthomas48',
    license: 'Unsplash License',
  },
  {
    id: 'oregon-coast-range',
    title: 'The coast in the mist',
    location: 'Oregon Coast Range',
    country: 'United States',
    description: 'Sea mist softens the evergreen trees and coastal cliffs of Oregon’s Coast Range.',
    photographer: 'Emma Swoboda',
    sourceUrl: 'https://unsplash.com/photos/V8NgtwHHn50',
    imageUrl: 'backgrounds/oregon-coast-range.jpg',
    creditUrl: 'https://unsplash.com/@emmakphoto',
    license: 'Unsplash License',
  },
  {
    id: 'lake-pukaki',
    title: 'Beyond the blue water',
    location: 'Lake Pukaki',
    country: 'New Zealand',
    description: 'The Southern Alps rise beyond Lake Pukaki’s blue water, seen from Peter’s Lookout on New Zealand’s South Island.',
    photographer: 'Anna Jackowska',
    sourceUrl: 'https://unsplash.com/photos/QJKGE4yKMQ4',
    imageUrl: 'backgrounds/lake-pukaki.jpg',
    creditUrl: 'https://unsplash.com/@lucyjac',
    license: 'Unsplash License',
  },
  {
    id: 'isojarvi',
    title: 'A forest reflected',
    location: 'Isojärvi',
    country: 'Finland',
    description: 'Pine and birch trees line the still water at Isojärvi, their reflections meeting the pale sky on the lake.',
    photographer: 'Monika Sojčáková',
    sourceUrl: 'https://unsplash.com/photos/dduDzcGpnF0',
    imageUrl: 'backgrounds/isojarvi.jpg',
    creditUrl: 'https://unsplash.com/@white_on_white',
    license: 'Unsplash License',
  },
  {
    id: 'lofoten',
    title: 'Between the clouds',
    location: 'Lofoten',
    country: 'Norway',
    description: 'Low cloud drifts between steep mountains above the water in Norway’s Lofoten islands.',
    photographer: 'Daniel Seßler',
    sourceUrl: 'https://unsplash.com/photos/rSsQ4qXg41I',
    imageUrl: 'backgrounds/lofoten.jpg',
    creditUrl: 'https://unsplash.com/@danielsessler',
    license: 'Unsplash License',
  },
  {
    id: 'lake-tovel',
    title: 'An alpine mirror',
    location: 'Lago di Tovel',
    country: 'Italy',
    description: 'Warm light catches the cliffs above Lago di Tovel, with forest and mountain slopes reflected in the clear alpine lake.',
    photographer: 'Pietro De Grandi',
    sourceUrl: 'https://unsplash.com/photos/aYQ6ijVfE-k',
    imageUrl: 'backgrounds/lake-tovel.jpg',
    creditUrl: 'https://unsplash.com/@peter_mc_greats',
    license: 'Unsplash License',
  },
  {
    id: 'gasadalur',
    title: 'Lights over the islands',
    location: 'Gásadalur',
    country: 'Faroe Islands',
    description: 'The northern lights glow above Gásadalur’s mountains and coastal village in the Faroe Islands.',
    photographer: 'Joshua Kettle',
    sourceUrl: 'https://unsplash.com/photos/l2rCjSLgBPw',
    imageUrl: 'backgrounds/gasadalur.jpg',
    creditUrl: 'https://unsplash.com/@joshuakettle',
    license: 'Unsplash License',
  },
]

export const fallbackPhoto: BackgroundPhoto = backgroundPhotos[0]!

const DAY_MS = 86_400_000
const CATALOG_EPOCH = Date.UTC(2026, 10, 26)

/** Select by the local calendar date, so DST and UTC midnight cannot skip photos. */
export function getDailyPhoto(date: Date, offset = 0): BackgroundPhoto {
  if (!Number.isFinite(date.getTime())) return fallbackPhoto

  const calendarDay = Math.floor(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - CATALOG_EPOCH) / DAY_MS,
  )
  const safeOffset = Number.isFinite(offset) ? Math.trunc(offset) : 0
  const index = ((calendarDay + safeOffset) % backgroundPhotos.length + backgroundPhotos.length)
    % backgroundPhotos.length

  return backgroundPhotos[index]!
}

export default fallbackPhoto
