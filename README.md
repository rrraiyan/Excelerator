# Excelerator

[![CI](https://github.com/rrraiyan/Excelerator/actions/workflows/ci.yml/badge.svg)](https://github.com/rrraiyan/Excelerator/actions/workflows/ci.yml)

**Open a workbook someone else built and see where every number comes from, what depends on it, and what to question before you rely on it.**

Most of us have been handed a spreadsheet with a dozen tabs and a deadline, and no idea which cell is safe to touch. Excelerator reads the file and explains it in plain words. You don't need to know a single Excel formula to use it.

It runs entirely in your browser. The workbook is never uploaded, and the original file is never changed.

![The results page for an example café workbook: profit for the year is 49,032.19, all 260 formulas were worked out again with the same answers as Excel, and three things are listed as worth checking](docs/images/results.png)

*The example workbook that comes with the app: 12 sheets, 62 typed numbers and 260 formulas, with the final answers and the doubtful spots already picked out.*

## What you can do with it

| You want to know | What Excelerator shows |
|---|---|
| What is the answer in this file? | The results that look final, each with a name taken from the text beside it |
| Where does this number come from? | Its parts in plain words, such as "Sales for the year minus Costs for the year". Press any part to go one step further back, down to the numbers someone typed in |
| What happens if a price or a rate changes? | Move a slider and see every result that follows, old value beside new |
| How does it all fit together? | A map you can drag, zoom and search, which opens one branch at a time |
| Can I trust it? | Every formula worked out again and compared with Excel's own answer, plus a list of things worth checking |

![The map of the café workbook, with Profit for the year in the middle, Sales and Costs for the year on the right, and the breakdown of the number beside it](docs/images/map.png)

*Follow a number in both directions: what it is made of, and what it moves.*

![Trying a coffee price of 3.60 instead of 3.40: profit for the year goes from 49,032.19 to 57,075.40, and 54 numbers move in all](docs/images/try.png)

*Raise the price of a coffee from 3.40 to 3.60 and profit for the year goes from 49,032 to 57,075. The file itself stays as it was.*

### Things worth checking

Excelerator looks for the problems that are easy to miss in a large file:

- cells that show an error, and whether any result uses them
- a typed number sitting in a row of formulas, which stops updating when everything around it does
- links to other files
- hidden sheets, and sheets that nothing else uses
- results it could not confirm

### Finding your way around

- Your Excel tabs run along the bottom, in the same order as in the file.
- Search finds words, numbers and sheets. Filters narrow things down by sheet, typed or worked out, errors, changed or watched.
- Both side panels fold away or drag wider. There is a full screen view, a compact setting, and zoom on the map and the sheets.
- Watch the numbers you care about, write notes, and correct a name the app got wrong.
- A short tour shows newcomers around their own file.

## Quickstart

You need [Node.js](https://nodejs.org) 22.12 or newer and Git. No accounts or API keys.

```bash
git clone https://github.com/rrraiyan/Excelerator.git
cd Excelerator
npm ci
npm start
```

The commands are the same on Windows, macOS and Linux. Open http://localhost:4173, then drop in an `.xlsx` or `.xlsm` file, or start with the example workbook on the first page. Press `Ctrl+C` in the terminal to stop.

If PowerShell says that running scripts is disabled, use `npm.cmd ci` and `npm.cmd start`.

## Your data

- The file is read by code running in your own browser tab. There is no server that receives it, no account and no tracking.
- A browser test opens workbooks with outside connections allowed, records what the app asks for, and fails if anything goes to another address.
- Macros are never run. The app tells you when a file has them.
- Your notes, corrected names, ticks and watched numbers are kept in your browser, so they are there next time. One button deletes them all.

## How far you can trust its numbers

The app recalculates the workbook with its own engine and compares each result with the one Excel saved. Where the two differ, it shows Excel's number and says that it could not confirm it.

It has also been tested against Excel itself. In 47 real workbooks, typed numbers were changed in both programs and the results compared. All 36,689 results that Excelerator stated as changed matched Excel, and no change was missed. Where it cannot be sure, it says so.

[docs/accuracy.md](docs/accuracy.md) has the method, the coverage and the known differences.

## Limits

- It explains and tests a workbook. It cannot save changes back to Excel yet.
- It opens `.xlsx` and `.xlsm`. Files in `.xls` or `.xlsb`, and files with a password, need to be saved again from Excel first. The app says how.
- Files can be up to 500 MB. Above 2 million cells, it still shows the sheets, the parts of each number and the checks, but you cannot try numbers or see what a number moves.
- Numbers cannot be tried in a file that takes more than about 5 seconds to calculate, or where none of the results could be confirmed.
- Names come from the text around a cell. They are usually right, and you can correct them.
- Tested in Chromium and Firefox. Safari and screen readers have not been tested.

## How it works

```
workbook (.xlsx, .xlsm)
  │   everything below runs in one Web Worker, so the page stays responsive
  ▼
src/package     unzips the file and reads the cells as a stream, within fixed limits
  ▼
src/engine      recalculates it, compares with Excel's results, builds the graph of which cell uses which
  ▼
src/analysis    finds names, final results, breakdowns and things worth checking
  ▼
src/ui          React pages: results, map, sheets, try a number, worth checking
```

**Built with** TypeScript, React and Vite. Calculation uses [Formualizer](https://github.com/PSU3D0/formualizer), a spreadsheet engine compiled to WebAssembly. [fflate](https://github.com/101arrowz/fflate) unzips the files and [saxes](https://github.com/lddubeau/saxes) reads the XML.

## Development

```bash
npm run dev          # development server with live reload
npm run typecheck    # TypeScript, strict
npm test             # unit tests
```

The browser tests need Playwright's browsers once:

```bash
npx playwright install chromium firefox
npm run e2e          # builds the app, then runs it in Chromium and Firefox
```

There are 484 unit tests and 219 browser tests. The browser tests run in both Chromium and Firefox and include automatic accessibility checks. [CI](.github/workflows/ci.yml) runs all of it on every push.

## Roadmap

- A spoken walkthrough of a workbook
- Saving tried numbers to a new copy of the Excel file
