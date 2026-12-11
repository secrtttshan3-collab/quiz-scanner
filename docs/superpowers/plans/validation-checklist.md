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

# Phase 2 validation

**Status (2026-12-11): the automated checks pass. The steps below need your phone and your real class record.**

## Your steps

- [ ] **1. Class list.** On the Attendance screen, choose your class record on the phone and on the laptop. Check that every name is a student. Delete any other text in column B (the blank template has "A U G U S T" at prelim B66).
- [ ] **2. Phone to laptop.** Take roll on the real phone, press "Send attendance", open the file on the laptop. Open it a second time: nothing should change.
- [ ] **3. Bonus.** Copy your class record into another folder **without renaming it**, and use that copy. Add the bonus to one quiz and to the exam. Open it in Excel and check the scores and grades. Press the button again: nothing should change. **Then undo it:** still on the copy, enter 0 under "At most" for each column you tried and run it again, so the points are free for your real file.
- [ ] **Phone setup.** Install the app to the phone's home screen. Send attendance to the laptop after class, so the phone is never the only place it is kept.
- [ ] **4. Item analysis.** Scan a real set, then compare one item's counts with the paper sheets.
- [ ] **5. Backup.** Press "Save backup" and keep the file in OneDrive.

## Already checked by machine

| Check | How | Result |
|---|---|---|
| Automated tests and type-check | `npm test`, `npm run build` | 125 tests pass |
| Roll call, backup, reopening the backup, bonus, item analysis | built app, phone-sized screen, stand-ins for the file dialogs | worked; no console errors |
| Offline | server stopped, page reloaded | Attendance screen opens with its data |

Not checked at all: a real phone, sharing the file from a phone, the real file dialogs, opening a bonus-written file in Excel, printing the analysis.


# Phase 3a validation

**Your steps** (not checked by machine: paper, real photographs, a real phone)

- [ ] **1. Print both sets.** Save a quiz with a Set B and compare the Set B key on screen with your test paper. Print: one Set A page and one Set B page.
- [ ] **2. Same knowledge, same score.** Shade one Set A and one Set B sheet with the same answers to the same questions. Photograph both. Each shows its own set and the two scores are equal.
- [ ] **3. Old sheet.** Scan a sheet without a set mark for a two-set quiz: it must show no score until you choose A or B.

# New A-D form (2026-12-11)

The sheet now copies the department's own form: A-D, columns of 17, 17 and 16, "X to change an answer". Sheets printed earlier (A-E, two columns) no longer read.

Checked by machine on 48 real scans (one scanner PDF): 46 read in the built app, 2 not found (corner squares cut or touching the next sheet's). Four sheets compared by eye matched on every item.

- [ ] **1. Print** the new sheet at 100% / "Actual size". The corner squares must print whole.
- [ ] **2. Real exam.** Enter the key, load the scanner PDF, and compare a few scores with hand checking.
- [ ] **3. Cutting and scanning.** Leave some white around the corner squares when the scanner app crops.

# Phase 4 validation

Checked by machine: reading a made-up exam spreadsheet, the preview ticks, and writing with a backup.

- [ ] Download the real exam spreadsheet from Google Sheets and open it on the Online exam screen.
- [ ] Count how many names match your class list without picking by hand.
- [ ] Write one exam to a **copy** of the class record and compare a few scores with the exam app, including any with manually graded items.

# Phase 5 validation

Checked by machine: names reaching all five sheets, blocked formulas, removal, backup, attendance following a new name.

- [ ] On a **copy** of the real class record, add, fix and remove one student on the Class list screen.
- [ ] Open the copy in Excel: no repair message, and names and grades are right on prelim, midterm, semi, final and gradesheets.
- [ ] If the save is blocked, note which cells it lists.
