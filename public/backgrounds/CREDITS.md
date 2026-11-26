# Background photography

These eight photographs are bundled with Frogpond so the new tab works offline.
The proof of concept changes its photograph at local midnight and repeats its
curated catalog every eight days. It does not download newly published photos.
`src/services/photos.ts` is the provider boundary for adding more images or a
future live service.

The images were downloaded on 26 November 2026 from the photographers' Unsplash
pages. Source pages were checked for location, author and license. The Lago di
Braies photograph is also documented on Wikimedia Commons as a pre-June-2017
Unsplash photograph under CC0. Photographer credits and source links are shown
in the app's photo details.

## Files and sources

| Bundled file | Location supplied by source | Photographer | Source | License | Bundled pixels |
| --- | --- | --- | --- | --- | --- |
| `tuscany.jpg` | Tuscany, Italy | [Grigory Mikhaylov](https://unsplash.com/@grixate) | [Original photograph](https://unsplash.com/photos/AsFcUp-6Wro) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |
| `braies.jpg` | Lago di Braies, Italy | [Luca Bravo](https://unsplash.com/@lucabravo) | [Wikimedia provenance and license](https://commons.wikimedia.org/wiki/File:Lago_di_Braies,_Braies,_Italy_(Unsplash_HK-lMcoBnMM).jpg), [original photograph](https://unsplash.com/photos/HK-lMcoBnMM) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3200 × 2134 |
| `yosemite.jpg` | Yosemite Valley, United States | [jms](https://unsplash.com/@jmsdono) | [Original photograph](https://unsplash.com/photos/YIgNXfXwYFU) | [Unsplash License](https://unsplash.com/license) | 3200 × 2134 |
| `walvis-bay.jpg` | Walvis Bay, Namibia | [Colin Watts](https://unsplash.com/@colinwatts) | [Original photograph](https://unsplash.com/photos/r3wH8lliUxs) | [Unsplash License](https://unsplash.com/license) | 3000 × 2000 |
| `inverness.jpg` | Inverness, United Kingdom | [Emilie CRƧƧRD](https://unsplash.com/@emilie_crssrd) | [Original photograph](https://unsplash.com/photos/93IsjaSDBI0) | [Unsplash License](https://unsplash.com/license) | 3200 × 2000 |
| `san-valentino.jpg` | San Valentino, Italy | [Luca Bravo](https://unsplash.com/@lucabravo) | [Original photograph](https://unsplash.com/photos/1RqXSxGfb0M) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |
| `landmannalaugar.jpg` | Landmannalaugar, Iceland | [Alexander Sinn](https://unsplash.com/@swimstaralex) | [Original photograph](https://unsplash.com/photos/bBucmsH9LBc) | [Unsplash License](https://unsplash.com/license) | 3200 × 2138 |
| `iceland-road.jpg` | Iceland (the photographer describes the Ring Road) | [Liz Furze](https://unsplash.com/@lizfuh) | [Original photograph](https://unsplash.com/photos/psHZcSXpuRc) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |

## Download provenance

Each image was requested as JPEG from Unsplash's image CDN with
`w=3200&q=85&fit=max&fm=jpg`. This resizes while preserving aspect ratio and
recompresses the image. No content was generated or retouched. The app displays
the images with a responsive `object-fit: cover` crop.

| File | Image CDN URL before resize parameters |
| --- | --- |
| `tuscany.jpg` | `https://images.unsplash.com/photo-1662638178895-eefbe64bb2cc` |
| `braies.jpg` | `https://images.unsplash.com/photo-1489945745670-d03bda2e87ac` |
| `yosemite.jpg` | `https://images.unsplash.com/photo-1516646255117-f9f933680173` |
| `walvis-bay.jpg` | `https://images.unsplash.com/photo-1658239828111-75a642ac6b6d` |
| `inverness.jpg` | `https://images.unsplash.com/photo-1575994942168-551efae6cc8d` |
| `san-valentino.jpg` | `https://images.unsplash.com/photo-1515019915774-f4887104b715` |
| `landmannalaugar.jpg` | `https://images.unsplash.com/photo-1727197093259-e89dc8ccd8ee` |
| `iceland-road.jpg` | `https://images.unsplash.com/photo-1496954540267-713a456b8cfe` |

Descriptions and display titles in Frogpond are original editorial text.
Locations follow the photo sources; coordinates are supplied only where the
source documents them. No exact coordinates were guessed.
