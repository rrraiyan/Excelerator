# Excelerator

[![CI](https://github.com/rrraiyan/Excelerator/actions/workflows/ci.yml/badge.svg)](https://github.com/rrraiyan/Excelerator/actions/workflows/ci.yml)

**Open a workbook someone else built and see where every number comes from, what depends on it, and what to question before you rely on it.**

### [Try the live demo](https://rrraiyan.github.io/Excelerator/?example)

The demo opens an example café workbook, with nothing to install. You can also [open a file of your own](https://rrraiyan.github.io/Excelerator/).

Most of us have been handed a spreadsheet with a dozen tabs and a deadline, and no idea which cell is safe to touch. Excelerator reads the file and explains it in plain words. You don't need to know a single Excel formula to use it.

It runs entirely in your browser. Your workbook is never uploaded, and the original file is never changed.

![The results page for an example café workbook: profit for the year is 49,032.19, all 260 formulas were worked out again with the same answers as Excel, and three things are listed as worth checking](docs/images/results.png)

*The example workbook: 12 sheets and 260 formulas, with the final answers and the doubtful spots already picked out.*

## What you can do with it

| You want to know | What Excelerator shows |
|---|---|
| What is the answer in this file? | The results that look final, each with a name taken from the text beside it |
| Where does this number come from? | Its parts in plain words, such as "Sales for the year minus Costs for the year". Press a part to go one step further back |
| What happens if a price or a rate changes? | Move a slider and watch the results change, old value beside new |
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

- A short tour shows newcomers around their own file.
- Search and filters cover every sheet, and your Excel tabs run along the bottom in their usual order.
- You can watch the numbers you care about, write notes, and give any number a clearer name.

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22.12 or newer and Git.

```bash
git clone https://github.com/rrraiyan/Excelerator.git
cd Excelerator
npm ci
npm start
```

Then open http://localhost:4173. If PowerShell says that running scripts is disabled, use `npm.cmd ci` and `npm.cmd start`.

## Your data

- Your file is read inside your own browser tab. There is no server that receives it, no account and no tracking.
- The page may only connect to the site it came from. Browser tests in Chromium and Firefox try to send data elsewhere, and fail unless the browser blocks it.
- Macros are never run. The app tells you when a file has them.
- Your notes and names are kept in your browser, and one button deletes them all.

## How far you can trust its numbers

Every formula is worked out again and compared with the answer Excel saved in the file. When the two differ, you see Excel's number and a note that it could not be confirmed.

- **Against Excel itself:** typed numbers were changed in 47 real workbooks, in Excelerator and in Excel. All 36,689 results it stated as changed matched.
- **On other people's files:** it was run on more than 2,000 public workbooks, from old office files to ones built to break spreadsheet readers, without a single crash.

[docs/accuracy.md](docs/accuracy.md) has the method and the details.

## Good to know

- It opens `.xlsx` and `.xlsm` files up to 500 MB. Save an older `.xls` or a file with a password again from Excel first.
- Formulas are recalculated, and numbers can be tried, in files of up to 2 million cells. Larger ones can still be explored.
- It is for understanding and testing. Your changes are not written back to the file.
- It is tested in Firefox and in Chromium, which Chrome and Edge are built on. Safari has not been tested yet.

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

The 499 unit tests and 242 browser tests, which include accessibility checks, run on every push. The live demo is updated only when all of them pass. See the [CI workflow](.github/workflows/ci.yml).

## Roadmap

- A spoken walkthrough of a workbook
- Saving tried numbers to a new copy of the Excel file
