# No-Fry Ride

No-Fry Ride tells a passenger travelling in the Bicol Region which seat in a car, commuter van, jeepney, or provincial bus stays out of direct sun for their trip.

## Running locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Build the offline map, terrain, road graph, and place index following [data/README.md](data/README.md).
3. Start the dev server:
   ```bash
   npm run dev
   ```

## How the answer is worked out

- Your trip is routed offline across a Bicol road and ferry graph, scaled by the traffic level you pick.
- The route is split into short steps (at most 15 seconds each) with location, travel heading, and Philippine clock time, leaving ferry crossings out of the seat totals.
- At each step, the sun's azimuth and elevation are calculated and rotated into the vehicle's own frame.
- Uphill and downhill roads tilt the vehicle, using the slope of the road averaged over about 300 m.
- The land toward the sun is checked against the terrain, so a mountain that hides a low sun counts as shade.
- **On foot:** inside a town, the skyline of buildings and trees is worked out ahead of time for both sides of every street. The app compares the fastest way with a shadier one and names the side to walk on.
- For every seat, rays from head, torso, and lap are tested against the vehicle's window openings so light never passes through walls or the roof.
- Passenger seats are ranked by weighted sun time across the road part of the trip, and the shadiest seats are recommended.

## Limits

- Covers the Bicol Region only.
- Assumes a clear sky with no clouds.
- In vehicles, shade from trees, buildings, overhangs and window tint is ignored.
- Shady walks cover the area around each town centre. Elsewhere the app only shows the way and says it has no shade data.
- Walking shade is an estimate: outlines and heights come from satellite images, are a few metres off, and miss awnings and new buildings.
- Travel times are estimates. Car speeds come from about 4,300 km of public GPS recordings on Bicol roads, by road type and slower in towns. Most recordings are from 2010 to 2013, and few cover Partido's side roads or Caramoan. Vans, buses and jeepneys are fitted to 13 real trips. On recordings kept aside for checking, a typical trip was 11 to 12% off. Traffic is a manual setting, not live.
- Vehicle dimensions, window openings, and seat layouts are typical estimates, not exact blueprints.
- Sideways tilt on banked curves is not counted, and hills do not change the travel time.
- Road slopes come from heights 30 m apart that include trees and roofs, so they are estimates, roughest on forest roads. They are capped at 18%.
- Mountain shade uses heights averaged over about 150 m. It covers land more than 500 m away; banks and small hills right beside the road are not counted.

## Contact and corrections

No-Fry Ride is made and maintained by **James Ryan Gallego**.

- Email: [gallegojamesryan719@gmail.com](mailto:gallegojamesryan719@gmail.com)
- GitHub: [james719-code](https://github.com/james719-code)
- LinkedIn: [James Ryan Gallego](https://ph.linkedin.com/in/james-ryan-gallego-27a337329)

Get in touch if something is wrong, needs changing, or should be credited differently or taken down. To help fix it quickly, please include:

- **Wrong seat, route or time:** the start, destination, date, departure time, vehicle and seat, plus what happened on the real trip.
- **Bus company details:** the route and the correct company name.
- **Credit or removal requests:** what it concerns and where it appears.
- **A bug:** your device and browser, and a screenshot if you can.

Mistakes in the roads or place names themselves are best fixed at [OpenStreetMap](https://www.openstreetmap.org/fixthemap). They reach this app the next time its map data is rebuilt.

## Please note

- **For public, personal use only.** The app is free for passengers planning their own trips. It is not for business or commercial use.
- **Estimates only.** Seat advice, sun times, routes and travel times can be wrong, and come with no guarantee. Do not rely on them for safety, health or medical decisions, or for catching a connection.
- **Not for driving.** This is for passengers choosing a seat, not for navigation. Follow the driver, road signs and official advisories.
- **Independent project.** It is not affiliated with, sponsored by or endorsed by any bus company, transport operator, government office, or data provider, including the European Union, ESA, DLR and Airbus. Company names, including Florencia, MRR, JC Liner and A Team, only identify who runs a route and belong to their owners. Routes and operators may change.
- **Privacy.** There are no accounts, ads or tracking in the app. Trips are worked out in your browser. Links that open a ready-made trip carry the place names in the page address, so the company hosting the site can see those, along with ordinary visit logs.

## Copyright and licences

Copyright © 2026 James Ryan Gallego. The project's own code and artwork have no open licence, so please ask before copying or reusing them. Business or commercial use is not permitted.

This does not cover other people's work, which keeps its own terms:

- **Map data:** the road, walking, place and map files built from OpenStreetMap and Overture are available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Anyone sharing them must keep the credit and that licence.
- **Terrain, town and boundary data:** see the credits below.
- **Software libraries and fonts:** MIT, ISC, BSD, Apache 2.0 and SIL Open Font License, as stated in each package.

## Data credits

- Map features, roads, and place names: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the Open Database License (ODbL).
- Town and city locations: [GeoNames](https://www.geonames.org/about.html), under CC BY 4.0.
- Town codes and 2024 census populations: [Philippine Statistics Authority](https://psa.gov.ph/).
- Building outlines for walking shade: [Overture Maps Foundation](https://overturemaps.org/), from © OpenStreetMap contributors, Microsoft and Google Open Buildings, under the ODbL.
- Building heights: Google Open Buildings 2.5D Temporal (2023), used under the ODbL.
- Tree heights: High Resolution Canopy Height Maps by WRI and Meta, under CC BY 4.0, simplified for this app.
- Vector map tiles: Protomaps.
- Terrain elevation: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. Anyone passing on the terrain files in `public/map` must follow the same [licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf), including these notices.
- Terrain around the region: SRTM and GMTED2010 courtesy of the U.S. Geological Survey, and ETOPO1 courtesy of NOAA, via [Mapzen](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Bicol provincial boundaries: geoBoundaries.

## Checks

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run e2e
```

`npm run e2e` runs the browser tests in Microsoft Edge and needs the map data built first. GitHub does not run them, so run them yourself before pushing a change to how pages look or work.

## Going live

The site is plain files on Cloudflare Pages, with no server code. `.github/workflows/deploy.yml` checks every pull request, and puts `main` live after each push if every check passes.

The map files are part of the site. A copy is kept in Cloudflare R2 rather than Git, which would hold on to every old version; the workflow fetches it from there.

To set it up once:

1. In the Cloudflare dashboard, turn on R2. Then sign in here and create the storage and the site:
   ```bash
   npx wrangler login
   npx wrangler r2 bucket create no-fry-ride-maps
   npx wrangler pages project create no-fry-ride --production-branch main
   ```
2. Upload the map files with `npm run map:upload`, then commit `data/map-version.json`.
3. Create a Cloudflare API token with two account permissions: Cloudflare Pages (Edit) and Workers R2 Storage (Read).
4. Create the GitHub repository. In its settings, under Secrets and variables > Actions, add the token as `CLOUDFLARE_API_TOKEN` and your account ID as `CLOUDFLARE_ACCOUNT_ID`.
5. Push `main`.

After rebuilding the map, repeat step 2 and push. Pull requests from forks cannot fetch the map files, so their checks fail; run those yourself.

**Caching.** `public/_headers` lets browsers keep scripts, pictures, fonts and map files for a year. Each has a version in its address that changes with the file, so updates still arrive at once. The build also repacks the two road files to about a third of their size (`build/mapFiles.ts`).
