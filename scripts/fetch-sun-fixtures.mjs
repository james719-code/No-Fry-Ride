// Saves US Naval Observatory sun positions used as an independent check on src/core/sun.ts.
import fs from 'node:fs'
const places = { naga: [123.1948, 13.6218], legazpi: [123.7438, 13.1391] }
const dates = ['2026-03-20', '2026-05-10', '2026-06-21', '2026-09-23', '2026-12-21']
const utcHours = ['23:00:00', '01:30:00', '03:45:00', '06:00:00', '08:30:00']
const jobs = Object.entries(places).flatMap(([place, [lng, lat]]) =>
  dates.flatMap((date) => utcHours.map((time) => ({ place, lng, lat, date, time }))))
const out = []
for (let i = 0; i < jobs.length; i += 5) {
  out.push(...(await Promise.all(jobs.slice(i, i + 5).map(async (j) => {
    const r = await fetch(`https://aa.usno.navy.mil/api/celnav?date=${j.date}&time=${j.time}&coords=${j.lat},${j.lng}`)
    const sun = (await r.json()).properties.data.find((d) => d.object === 'Sun')
    return sun && { place: j.place, lng: j.lng, lat: j.lat, time: `${j.date}T${j.time}Z`, azimuth: sun.almanac_data.zn, elevation: sun.almanac_data.hc }
  }))))
}
const rows = out.filter(Boolean)
fs.writeFileSync('tests/fixtures/usno-sun.json', JSON.stringify(rows, null, 1) + '\n')
console.log(rows.length, 'positions')
