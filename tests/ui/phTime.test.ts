import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  defaultDepartureMs,
  phDateTimeToUtcMs,
  roundUpTo15Minutes,
  utcMsToPhDateTime,
} from '../../src/hooks/phTime'

const PH_TIME_MODULE_URL = pathToFileURL(
  fileURLToPath(new URL('../../src/hooks/phTime.ts', import.meta.url)),
).href

describe('Philippine time conversion (UTC+8, no DST)', () => {
  it('converts UTC epoch ms to Philippine date and time across midnight boundaries', () => {
    // 2026-06-15 16:30 UTC is 2026-06-16 00:30 PHT
    expect(utcMsToPhDateTime(Date.parse('2026-06-15T16:30:00Z'))).toEqual({
      date: '2026-06-16',
      time: '00:30',
    })

    // 2026-01-01 00:00 UTC is 2026-01-01 08:00 PHT
    expect(utcMsToPhDateTime(Date.parse('2026-01-01T00:00:00Z'))).toEqual({
      date: '2026-01-01',
      time: '08:00',
    })

    // 2026-12-31 16:00 UTC is 2027-01-01 00:00 PHT (year rollover)
    expect(utcMsToPhDateTime(Date.parse('2026-12-31T16:00:00Z'))).toEqual({
      date: '2027-01-01',
      time: '00:00',
    })
  })

  it('converts Philippine date and time to UTC epoch ms without daylight saving', () => {
    // Winter in northern hemisphere
    expect(phDateTimeToUtcMs('2026-01-15', '08:00')).toBe(
      Date.parse('2026-01-15T00:00:00Z'),
    )

    // Summer in northern hemisphere (still UTC+8, never UTC+9 or UTC+7)
    expect(phDateTimeToUtcMs('2026-07-15', '08:00')).toBe(
      Date.parse('2026-07-15T00:00:00Z'),
    )

    // Early morning PHT maps to previous calendar date in UTC
    expect(phDateTimeToUtcMs('2026-03-20', '06:45')).toBe(
      Date.parse('2026-03-19T22:45:00Z'),
    )
  })

  it('rejects invalid dates and times', () => {
    expect(phDateTimeToUtcMs('2026-02-30', '10:00')).toBeNull()
    expect(phDateTimeToUtcMs('2026-03-10', '25:00')).toBeNull()
    expect(phDateTimeToUtcMs('', '10:00')).toBeNull()
  })

  it('rounds timestamps up to the next 15-minute boundary', () => {
    // Exact boundary stays unchanged
    const exact = Date.parse('2026-06-01T00:15:00Z') // 08:15 PHT
    expect(roundUpTo15Minutes(exact)).toBe(exact)

    // 1 ms past boundary rounds up to next 15 min
    expect(roundUpTo15Minutes(exact + 1)).toBe(
      Date.parse('2026-06-01T00:30:00Z'),
    )

    // 23:50 PHT rounds up to 00:00 next day PHT
    const lateNight = phDateTimeToUtcMs('2026-06-01', '23:50')!
    expect(utcMsToPhDateTime(defaultDepartureMs(lateNight))).toEqual({
      date: '2026-06-02',
      time: '00:00',
    })
  })

  it.each(['America/New_York', 'Pacific/Honolulu', 'Europe/London'])(
    'produces identical UTC+8 results when the process time zone is %s',
    (tz) => {
      const script = `
        import { utcMsToPhDateTime, phDateTimeToUtcMs, defaultDepartureMs } from ${JSON.stringify(PH_TIME_MODULE_URL)};
        const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const winterUtc = phDateTimeToUtcMs('2026-01-15', '07:30');
        const summerUtc = phDateTimeToUtcMs('2026-07-15', '07:30');
        const winterPh = utcMsToPhDateTime(winterUtc);
        const summerPh = utcMsToPhDateTime(summerUtc);
        const rounded = utcMsToPhDateTime(defaultDepartureMs(Date.parse('2026-07-15T15:46:00Z')));
        console.log(JSON.stringify({ localTz, winterUtc, summerUtc, winterPh, summerPh, rounded }));
      `
      const stdout = execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script],
        {
          env: { ...process.env, TZ: tz },
          encoding: 'utf8',
        },
      )
      const parsed = JSON.parse(stdout.trim()) as {
        localTz: string
        winterUtc: number
        summerUtc: number
        winterPh: { date: string; time: string }
        summerPh: { date: string; time: string }
        rounded: { date: string; time: string }
      }

      expect(parsed.localTz).toBe(tz)
      expect(parsed.winterUtc).toBe(Date.parse('2026-01-14T23:30:00Z'))
      expect(parsed.summerUtc).toBe(Date.parse('2026-07-14T23:30:00Z'))
      expect(parsed.winterPh).toEqual({ date: '2026-01-15', time: '07:30' })
      expect(parsed.summerPh).toEqual({ date: '2026-07-15', time: '07:30' })
      // 15:46 UTC = 23:46 PHT -> rounds up to 00:00 next day PHT
      expect(parsed.rounded).toEqual({ date: '2026-07-16', time: '00:00' })
    },
  )
})
