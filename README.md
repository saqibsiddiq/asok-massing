# Aakar

**What can you build on a piece of land in Bangkok?** Pick a plot around Asok, and Aakar works out what the law allows, designs up to three buildings that fit, and checks each one rule by rule.

### [Open Aakar →](https://asok-massing.vercel.app)

Nothing to install and no sign-up. A 100-second demo plays on the first visit.

[![A 21-floor tower on a plot in Asok, inside the blue shape of what the law allows](docs/plan.webp)](https://asok-massing.vercel.app)

It covers city plan zone พ.5 (Sukhumvit-Asok) and the land around it. It is a rough guide, not legal advice: see [what to trust](#what-to-trust).

## What you can do

| Find land | See the law |
|---|---|
| ![Empty plots in green on a map seen from above](docs/land.webp) | ![The height rule drawn as a slope from the road to the tower](docs/rule.webp) |
| Pick a plot that looks empty, draw your own, or type in its corners. Roads and off-limits land are cut out. | Press a rule to see it on the building, with the Thai text it comes from. |

| Follow the sun | Stand in the street |
|---|---|
| ![The city at 4 pm in December with the new shade marked](docs/sun.webp) | ![The tower seen from the pavement](docs/street.webp) |
| See whose light the building takes, hour by hour. | Look up at it from the pavement, or compare with a photo of today. |

You can also:

- Compare a tall tower, a low building and terraces, as homes, offices, shops, shops with homes, or a hotel.
- Slide the budget and the garden, and watch the building change.
- Add the land next door, unless it is off limits, such as a school or government land.
- See a rough cost, and the price it would have to sell for.
- Ask the chat a question, or tell it what to change.
- Take away a link, a report, a spreadsheet, a 3D model or a picture.

## An example

The plot in the picture is 1,904 m² on Asok Montri Road. For homes, Aakar finds:

| | Floors | Homes | Floor area | Times the land (law allows 10) |
|---|---|---|---|---|
| Tall tower | 21 | 160 | 13,286 m² | 6.98 |
| Low building | 7 | 94 | 9,094 m² | 4.78 |
| Terraces | 14 | 88 | 7,781 m² | 4.09 |

The tower stops well short of 10 because of the height rule: no part may be higher than twice its distance to the far side of the road. So the road's width matters, and here it is our guess of 30 m. At 20 m the tower drops to 18 floors, and at 35 m it rises to 24. That is why the width can be changed right in the panel, and why the checks that depend on it say "to confirm" and not "pass".

## How it works

1. **Measure.** The plot goes from map coordinates to metres (UTM zone 47N).
2. **Step back.** Each side loses everything closer than its setback. Concave plots need no special case.
3. **Slope.** The height rule becomes a larger setback from the road for every higher floor. Steps 2 and 3 give the blue shape.
4. **Fill.** Floors are stacked inside it until a rule or the budget stops them.
5. **Check.** The finished building is measured again and compared with the rules. Each result is pass, fail or "to confirm", with its clause.

These steps use no AI, so the same plot always gives the same answer. They know nothing about the map or the screen either, so they can be tested alone. The AI is only in the chat, which reads these results and changes the plan through the same actions as the buttons. It can still word things wrongly, so trust the panels over the chat.

A new design takes about 5 to 10 ms on the laptop it was built on, so the building can follow a slider.

## Run it yourself

You need Node 24 or newer.

```bash
git clone https://github.com/saqibsiddiq/asok-massing.git
cd asok-massing
npm install
npm run dev
```

It all works without a key, with built-in answers in the chat. For AI answers, put one key in `.env.local`. It stays on the server and never reaches the browser.

```
ANTHROPIC_API_KEY=...   # Claude, used first
GEMINI_API_KEY=...      # Google Gemini, used if there is no Claude key
```

| Command | What it does |
|---|---|
| `npm test` | About 450 quick tests of the rules, shapes and designs |
| `npm run test:e2e` | About 100 tests of the real page, in your installed Chrome |
| `npm run bench` | Measures the speed |
| `npm run data` | Downloads the map data and builds it again |

## Find your way in the code

React, TypeScript, MapLibre for the map, and Three.js for the buildings.

| Folder | What is in it |
|---|---|
| [`src/rules`](src/rules) | The law. Every number and its clause is in [`limits.ts`](src/rules/limits.ts) |
| [`src/geom`](src/geom) | Shapes, setbacks, coordinates |
| [`src/solve`](src/solve), [`src/design`](src/design) | The allowed space, and the three designs |
| [`src/render`](src/render), [`src/street`](src/street), [`src/city`](src/city) | The map, the 3D and the street view |
| [`src/ui`](src/ui), [`src/state`](src/state) | The page, and what it remembers |
| [`src/chat`](src/chat), [`api`](api) | The chat, in the browser and on the server |
| [`src/land`](src/land), [`src/money`](src/money), [`src/export`](src/export) | Pieces of land, costs, files to save |
| [`scripts`](scripts) | Builds the map data in `public/data` |

[`BLUEPRINT.md`](BLUEPRINT.md) is the plan written before the build. Where the two differ, the code is right.

## What to trust

| | How sure |
|---|---|
| The rules | Read from the Thai texts. Where the law is unclear, the check says it is our reading |
| The city plan | The one from 2556 (2013). A new plan is being drafted and is not in here |
| The zone line | Traced from the printed map, good to about 40 m |
| Road widths | **Guesses.** The map data gives a width for 3 of 1,509 roads, so the rest come from the kind of road |
| Plot outlines | Estimates, not title deeds. Empty on the map does not mean for sale |
| Buildings around the plot | About two in three heights are estimates |
| Costs and prices | Rough guesses. You can put in your own |
| Windows, colours, cars, garden trees | Made up, to look right |

## Sources

- **Law:** Bangkok Comprehensive Plan 2556; Bangkok building control ordinance 2544; the 2530 ordinance for Ratchadaphisek Road; Ministerial Regulations 7, 33, 55 and 61.
- **Buildings, roads, land and trees:** © OpenStreetMap contributors, under the [Open Database License](https://www.openstreetmap.org/copyright).
- **Background map:** [OpenFreeMap](https://openfreemap.org), © OpenMapTiles.
- **Street photos:** Google Street View, loaded only when asked for.
