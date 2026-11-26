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
