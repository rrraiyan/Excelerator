# Compare with real Excel

Needs Windows and Excel. Work only on copies in a temporary folder, and delete them afterwards: the outputs hold workbook contents.

```powershell
npx vite build --ssr tests/excel/dump.ts --outDir node_modules/.xl/dump
npx vite build --ssr tests/excel/compare.ts --outDir node_modules/.xl/compare
powershell -File tests/excel/functions.ps1 -Work <folder>
node node_modules/.xl/dump/dump.js <folder>/functions.xlsx <folder>/functions.ours.json every
powershell -File tests/excel/excel.ps1 -Work <folder> -Ids functions
node node_modules/.xl/compare/compare.js <folder>
```

`cashflows.ps1` writes 400 made-up cash flows for `IRR`, `XIRR` and `RATE`. For other workbooks, copy `ID.xlsx` into the folder and start at `dump.js`.

`matched-DIFFERENT`, `changed-DIFFERENT` and `MISSED` are the failures.
