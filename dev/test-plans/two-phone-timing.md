# Timing an evening with two real phones

**Question:** is the median time from opening the scanned link to the film showing on both phones 30 seconds or
less? Automated runs cannot answer this, because people read and think. One session with 5 couples takes about
20 minutes.

## Set up, once

1. Put both phones and the computer on the same Wi-Fi.
2. In the repository, run `npm run migrate:local`, then `npm run preview -- --ip 0.0.0.0`. If Windows asks,
   allow Node on private networks. On Windows `migrate:local` needs Git Bash, so in PowerShell run this once first:
   `$env:npm_config_script_shell = "C:\Program Files\Git\bin\bash.exe"`. A database that already has the tables
   makes `migrate:local` stop with "table users already exists"; carry on with `preview`.
3. Find the computer's address with `ipconfig` (the IPv4 address, such as 192.168.1.20).
4. On phone A, open `http://<that address>:8787`. The landing page should appear.

Once the app is deployed, skip this and open the real address instead.

## Each round

Use two people who have not seen the questions. Ask them not to discuss their answers. A third person times.

1. Person A opens the landing page and stops.
2. Say: "Find a film for tonight, together." Do not help.
3. Person B scans the code with the normal camera. **Start the stopwatch when B taps the link the camera shows.**
4. **Stop it when the film's title is on both phones.**
5. Write down the seconds, each person's taps, and anything that made either of them hesitate.
6. Ask: "Would you watch that?" The picker is a placeholder, so this is for interest and does not affect the result.

| Round | Seconds | Taps A | Taps B | Same film on both? | Where they hesitated |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |

## Reading the result

- **Pass:** the middle of the five times is 30 seconds or less, nobody needs more than 6 taps, and the film is the
  same on both phones every time.
- Count a round where someone changed an answer or got lost. Leave out a round only if something outside the app
  interrupted it.
- If the middle time is over 30 seconds, the notes on hesitation say which question to shorten first.

## Worth trying once each

- Lock one phone in the middle of the questions for a minute, then unlock it.
- Type the code instead of scanning it. On phone B, open the same address and tap "Have a code?".
- Send the card to another phone by the share sheet, and start a game from its link. Do this on an iPhone and on an
  Android phone: the share sheets have not been tested on either.
