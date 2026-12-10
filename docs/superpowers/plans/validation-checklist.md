# Phase 1 validation

**Status (2026-12-10): not finished.** The automated checks pass. The real print-and-photograph test is still to be done.

## Run the app

```powershell
npm install
```

```powershell
npm run dev
```

`npm test` needs a copy of your class record at `test/fixtures/Class Record Template.xlsx`. It is not committed to git.
`npm run build` produces the static site in `dist/` (any static host, including GitHub Pages).

## Your steps

- [ ] **1. Print.** Answer sheet screen, 50 items, short bond. Print at 100% / "Actual size". Check that all corner squares printed, and that the cut lines split the page into four equal sheets. Repeat once for long bond.
- [ ] **2. Fill and photograph.** Shade one sheet by hand with a pencil. Include one empty item, one double mark and one erased answer. Photograph it with your phone in ordinary classroom light, one sheet per photo.
- [ ] **3. Check the reading.** Also photograph one sheet that is slightly bowed, as it would be straight off a student's desk.
   Every clear mark reads correctly and every doubtful one is flagged. A wrong answer that is *not* flagged is a failure: keep the photo.
- [ ] **4. Scanner batch.** Scan 10 cut sheets (some upside down) and check the same.
- [ ] **5. Live camera.** On a phone, over HTTPS (browsers block the camera over plain HTTP), use "Use camera".
- [ ] **6. Write to a copy of your class record** in Chrome or Edge on the computer. The app asks where to save the backup. Open the copy in Excel and check term grades, consolidated grades and the grade sheet.
- [ ] **7. Offline and sharing.** After publishing, load the site once, turn the network off and reload. Open the link in a second browser with no install or account.

## Already checked by machine

| Check | How | Result |
|---|---|---|
| Automated tests and type-check | `npm test`, `tsc --noEmit` | 96 tests pass |
| Reading rendered sheets with tilt, blur, noise, shadow, light pencil, upside down | 200 random images, 5,530 items | 0 unflagged wrong answers, 15 flagged, 9 images rejected |
| Written workbook in desktop Excel | sample names and scores, scratch copy | opens; formula and picture counts unchanged; term and consolidated grades compute |
| Built app: scan, review, write | browser, with stand-ins for the file dialogs | worked |
| Messy marks (ticks, crosses, dots, rings, light, erased) on cluttered photos | 150 images, 7,500 items | 0 unflagged wrong answers; ticks, rings, dots and light marks are mostly flagged |
| Bowed, creased or curled sheets | 84 simulated shapes | 0 unflagged wrong answers; gentle bends (to about 2 mm) read, worse ones rejected |
| Live site (https://mellow-tulumba-b17dcb.netlify.app), signed out | test sheet scan; reload with the site blocked | reads; works offline |
| Netlify badge on printouts | printed from the live site | covered the fourth sheet; fixed in print styles, **redeploy `dist/`** |
| Print layout | PDF from Edge: short and long bond, 50, 20 and 1 items | one page each |
| Built app after the last review fixes | browser, 10 images, 20 items | read as shaded; uncut page rejected; about 0.5 s per image |
| Built app with the server stopped | service worker | reloads and the reader runs |

Not checked at all: printing on paper, real photographs, the live camera, the real file dialogs, a real phone.
