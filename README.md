<div align="center">

# Scry 🔮

*a quiet little mood and habit tracker*

</div>

---

Scry is a place to check in on how you feel, tick off habits and write, then look back
and see what moves together. It wears *Mirrormere*, the still dark lake where Durin
looked in and saw a crown of stars. Tide's sister palette.

It runs in your browser. No ads, no one peeking. Your data stays on your device
unless you turn on sync, which keeps your devices in step through a small server
of your own. Everything is encrypted on the device with a passphrase only you
know before it is sent, so the server stores only ciphertext. Exports are
encrypted with the same passphrase.

- **Check-ins**: as many per day as you like, each with a mood, emotions and tags from your own lists, and a note
- **Activities**: log something you did as its own row in the day, with a time and an optional note
- **Grateful for and daily success**: one optional line each per day
- **Habits**: your own list, ticked off per day or only on the weekdays you pick, with a streak; archive one to keep its history
- **Streaks**: your check-in streak and the next milestone
- **Search**: find any check-in or activity note, gratitude or success line and jump to its day
- **Patterns**: the last 12 weeks at a glance (middling weeks in grey), mood on days with and without each habit and activity, mood by tag, and your most common emotions
- **Start of day**: a late night still counts as the day before, until the time you choose

## Run it yourself

```sh
npm install
npm run dev
npm test
npm run build
```

It's a static site (React + Vite), so `dist/` can go on any static host.

Raw exports from other apps go in `finch-export/`, which is gitignored.

<div align="center">

---

✦ · ✧ · ✦

</div>
