# Mileage Dollar Tracker

A personal tracker for keeping United MileagePlus Premier Silver status from year to year.

## Why it exists

United is removing the qualification path that combined a minimum number of segments with a lower
spend threshold. Without it, Silver depends on how much is spent on qualifying flights, so it helps
to know what each flight is actually worth toward status.

This project records past flights and works out the averages that matter:

- **PQP per dollar spent**, to show how close each ticket comes to United's revenue-based earning
  rate. Partner flights, award tickets and fare components that earn nothing all pull it down.
- **PQP per flight and per Premier qualifying flight (PQF)**, to estimate how many more trips a
  year needs at the current rate.
- **Dollars per flown mile**, to compare routes and cabins.

## What it is for

Every year the tracker should answer one question early enough to act on: **at the current pace, is
Silver on track?** If it isn't, the shortfall shows what would close the gap, such as one more trip,
buying up to a premium cabin or switching a partner itinerary to a United ticket.

Thresholds change from year to year, so each qualification year has its own Silver requirements.
They are entered per year rather than built into the code.

## Data per flight

| Field | Notes |
|---|---|
| Date | Departure date; it decides which qualification year the flight counts toward |
| Route | Origin and destination airports |
| Operating and marketing carrier | United, a Star Alliance partner or another partner |
| Cabin and fare class | For example `Y`, `K` or `J` |
| Price paid | The fare share that earns PQP |
| PQP earned | As posted to the MileagePlus account |
| PQF | Whether it counted as a Premier qualifying flight |
| Flown miles | Distance flown, for the dollars-per-mile comparison |

## Privacy

RFC 2119 keywords; the capitals are load-bearing.

This repository is public. **Flight history, prices and MileagePlus account details MUST NOT be
committed.** In the hosted app they live in the platform's data store. Local copies, such as exports
or imports, go in `data/`, which `.gitignore` excludes. Only code, docs and clearly fictional sample
data MAY be committed.

**The hosted app MUST require sign-in for every page and API route**, because it serves personal
data from a public URL.

## Status

No code yet. It will be a web app hosted on either Cloudflare Workers or AWS serverless; the
platform has not been chosen.

## License

MIT. See [LICENSE](LICENSE).
