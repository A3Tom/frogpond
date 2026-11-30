# Background photography

These sixteen photographs are bundled with Frogpond so the new tab works offline.
The proof of concept changes its photograph at local midnight and repeats its
curated catalog every sixteen days. It does not download newly published photos.
`src/services/photos.ts` is the provider boundary for adding more images or a
future live service.

The original eight images, from Tuscany through Iceland's Ring Road in the
tables below, were downloaded on 26 November 2026. The eight additions, from
Mam Tor through Gásadalur, were downloaded on 30 November 2026. All images came
from the photographers' Unsplash pages. Source pages were checked for location,
author and license. The Lago di Braies photograph is also documented on
Wikimedia Commons as a pre-June-2017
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
| `mam-tor.jpg` | Mam Tor, Hope Valley, United Kingdom | [Ian Cylkowski](https://unsplash.com/@iancylkowskiphotography) | [Original photograph](https://unsplash.com/photos/LtzvpgEfnGM) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |
| `lake-bled.jpg` | Lake Bled, Bled, Slovenia | [Adam Thomas](https://unsplash.com/@adamthomas48) | [Original photograph](https://unsplash.com/photos/uyQ5dXQq4sE) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |
| `oregon-coast-range.jpg` | Oregon Coast Range, Oregon, United States | [Emma Swoboda](https://unsplash.com/@emmakphoto) | [Original photograph](https://unsplash.com/photos/V8NgtwHHn50) | [Unsplash License](https://unsplash.com/license) | 3200 × 2134 |
| `lake-pukaki.jpg` | Lake Pukaki, Peter's Lookout, New Zealand | [Anna Jackowska](https://unsplash.com/@lucyjac) | [Original photograph](https://unsplash.com/photos/QJKGE4yKMQ4) | [Unsplash License](https://unsplash.com/license) | 3200 × 2134 |
| `isojarvi.jpg` | Isojärvi, Finland | [Monika Sojčáková](https://unsplash.com/@white_on_white) | [Original photograph](https://unsplash.com/photos/dduDzcGpnF0) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |
| `lofoten.jpg` | Lofoten, Norway | [Daniel Seßler](https://unsplash.com/@danielsessler) | [Original photograph](https://unsplash.com/photos/rSsQ4qXg41I) | [Unsplash License](https://unsplash.com/license) | 3200 × 2134 |
| `lake-tovel.jpg` | Lago di Tovel, Italy | [Pietro De Grandi](https://unsplash.com/@peter_mc_greats) | [Original photograph](https://unsplash.com/photos/aYQ6ijVfE-k) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |
| `gasadalur.jpg` | Gásadalur, Faroe Islands | [Joshua Kettle](https://unsplash.com/@joshuakettle) | [Original photograph](https://unsplash.com/photos/l2rCjSLgBPw) | [Unsplash License](https://unsplash.com/license) | 3200 × 2133 |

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
| `mam-tor.jpg` | `https://images.unsplash.com/photo-1708531813408-946164c8cb1f` |
| `lake-bled.jpg` | `https://images.unsplash.com/photo-1756394378625-9e5303619d6f` |
| `oregon-coast-range.jpg` | `https://images.unsplash.com/photo-1757482271002-c10d6f5c797b` |
| `lake-pukaki.jpg` | `https://images.unsplash.com/photo-1750203524332-130f67889512` |
| `isojarvi.jpg` | `https://images.unsplash.com/photo-1790956067879-dee10b3094fb` |
| `lofoten.jpg` | `https://images.unsplash.com/photo-1724271362985-7815c11fc252` |
| `lake-tovel.jpg` | `https://images.unsplash.com/photo-1482867784555-009c23b06af2` |
| `gasadalur.jpg` | `https://images.unsplash.com/photo-1706391989349-7882ece26c0c` |

Descriptions and display titles in Frogpond are original editorial text.
Locations follow the photo sources; coordinates are supplied only where the
source documents them. No exact coordinates were guessed.
