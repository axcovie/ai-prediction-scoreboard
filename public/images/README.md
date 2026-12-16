# Images

Put profile photos and company logos here. The site picks them up on the next build (`npm run build`, or any Vercel deploy). Anything missing shows a clean fallback: initials for people, the company name for logos.

## Profile photos: `people/`

Name each file after the person's id. Square images look best (at least 256×256). It can be `.jpg`, `.png`, `.webp` or `.svg`.

| File | Person |
|---|---|
| `people/musk.jpg` | Elon Musk |
| `people/altman.jpg` | Sam Altman |
| `people/amodei.jpg` | Dario Amodei |
| `people/zuckerberg.jpg` | Mark Zuckerberg |
| `people/benioff.jpg` | Marc Benioff |
| `people/huang.jpg` | Jensen Huang |
| `people/hassabis.jpg` | Demis Hassabis |
| `people/suleyman.jpg` | Mustafa Suleyman |

## Logos: `logos/`

Name each file after the company id. Use `.svg` when you can, or a transparent `.png`. Logos are shown about 22px tall, so wide wordmarks work fine.

| File | Company |
|---|---|
| `logos/tesla.svg` | Tesla |
| `logos/xai.svg` | xAI, now SpaceXAI (use whichever mark you prefer) |
| `logos/openai.svg` | OpenAI |
| `logos/anthropic.svg` | Anthropic |
| `logos/meta.svg` | Meta |
| `logos/salesforce.svg` | Salesforce |
| `logos/nvidia.svg` | Nvidia |
| `logos/google-deepmind.svg` | Google DeepMind |
| `logos/microsoft.svg` | Microsoft AI |

Optional: `logos/telem.svg` replaces the "T" mark in the "Built with Telem" badge at the top of the page.

For a new person or company, add them to `data/predictions.json` first, then add a file with the matching id. The build lists any file it couldn't match.

**Rights:** use photos and logos you're allowed to use, such as official press-kit images or images with a license that permits this use. Note the credit if the license requires one.
