# Accuracy

Excelerator uses its own calculation engine, so its results need checking against Excel. This page says how that was done and where the two still differ.

## Every time a file is opened

An Excel file holds each formula and the last result Excel worked out for it. Excelerator recalculates the formulas and gives every result a state:

| State | What it means |
|---|---|
| Same as Excel | Both programs give the same result |
| Could not confirm | They differ. Excel's result is the one shown |
| May change by itself | The formula uses random numbers or today's date, so it is not compared |
| No result in the file | The file was saved without one |
| Not checked | The file is too large, or takes too long to calculate |

## Tests with real Excel

The scripts in [`tests/excel`](../tests/excel) recalculate copies of workbooks in desktop Excel (16.0, Windows), change typed numbers in both programs and compare every result. The workbooks are private and are not part of this repository.

- **Opening:** 87 of 88 real workbooks open. The other one is damaged.
- **Recalculating:** 73 workbooks were calculated again in Excel. All 77,022 results marked "same as Excel" agreed with the fresh calculation.
- **Trying numbers:** in 47 workbooks, 36,689 results were stated as changed. All of them matched Excel, and no changed result was missed. Another 4,051 were marked unsure by the app.
- **Functions:** `tests/excel/functions.txt` holds 507 formulas. All 651 results marked "same as Excel" agree. 19 results differ, and the app marks them as not confirmed.

## Tests with public workbooks

The app was also run on 2,204 workbooks that other people made: 497 from the Enron email archive, and the test files of Apache POI, LibreOffice, ClosedXML and Calamine. Many of the test files are damaged on purpose. They were opened on temporary GitHub machines and are not part of this repository.

- None of them crashed the app. It refused 45 files, with a reason: they are damaged, locked with a password or not Excel files.
- All 497 Enron workbooks opened. They were converted from `.xls` with LibreOffice first.

`node tests/corpus/public.mjs <folder>` runs the same test on any folder of workbooks.

## Known differences

These come from the calculation engine:

- `CONFIDENCE.NORM`, `CONFIDENCE.T`, `CUMIPMT`, `CUMPRINC` and the `T.DIST`, `T.INV`, `F.DIST` and `F.INV` families differ when a whole-number argument is given a fraction.
- `FREQUENCY` with unsorted limits, `CHISQ.TEST`, `XNPV` and `XIRR` with a date before the first one, and `NETWORKDAYS` and `WORKDAY` with a negative date.
- `BETA.INV`, `BINOM.INV`, `CHISQ.INV` and `F.INV` with a probability of 0, `SERIESSUM` with a zero, and `SEQUENCE` with 0 rows.
- `MATCH` and `VLOOKUP` for the nearest value in an unsorted list give `#N/A`, where Excel returns some row.
- `IRR` can find a rate where Excel gives `#NUM!`. On 800 made-up cash flows, 783 agreed.

- Conditions with a percent sign, such as `SUMIF(A:A,">2%")`.
- `FORECAST.ETS`, `GETPIVOTDATA`, `STOCKHISTORY`, `VDB`, `DURATION` and the `CUBE` functions are not calculated.

When a file opens, the app shows Excel's own result for all of these. While you try numbers, extreme ones such as a negative date can still give a different result from Excel in the functions above, and in `COMBINA`, `DAYS360`, `YEARFRAC` and `ACCRINT`. It does not let you try numbers in a file that takes more than about 5 seconds to calculate, or where none of the results could be confirmed.

## Size

The largest workbook tested has 21.7 million cells in a 240 MB file. It opened in Chromium in 34 seconds on a desktop PC. Above 2 million cells a file is shown without being recalculated.
