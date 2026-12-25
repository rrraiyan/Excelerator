# Has real Excel write a workbook with 400 made-up cash flows and their IRR, XIRR and RATE.
# cashflows.ps1 -Work <folder>
param([Parameter(Mandatory)][string]$Work)
$ErrorActionPreference = 'Stop'
$random = New-Object Random 7
$rows = 400
$flows = New-Object 'object[,]' $rows, 8
$dates = New-Object 'object[,]' $rows, 8
for ($r = 0; $r -lt $rows; $r++) {
  # From heavy losses to very high returns; every fourth one changes sign more than once.
  $scale = [Math]::Pow(10, $random.NextDouble() * 3 - 2)
  $length = 3 + $random.Next(6)
  $day = 44000 + $random.Next(1000)
  for ($c = 0; $c -lt $length; $c++) {
    $flow = if ($c -eq 0) { -1000 } elseif ($r % 4 -eq 0) { ($random.NextDouble() - 0.4) * 2000 * $scale } elseif ($r % 4 -eq 1 -and $c -lt 3) { -500 * $random.NextDouble() } else { 1000 * $random.NextDouble() * $scale }
    $flows[$r, $c] = [Math]::Round($flow, 2)
    $dates[$r, $c] = [double]$day
    $day += 20 + $random.Next(500)
  }
}
$excel = New-Object -ComObject Excel.Application
try {
  $excel.Visible = $false; $excel.DisplayAlerts = $false
  $book = $excel.Workbooks.Add()
  $sheet = $book.Worksheets.Item(1); $sheet.Name = 'Flows'
  $sheet.Range("A1:H$rows").Value2 = $flows
  $sheet.Range("J1:Q$rows").Value2 = $dates
  $sheet.Range("S1:S$rows").Formula2 = '=IRR(A1:H1)'
  $sheet.Range("T1:T$rows").Formula2 = '=IRR(A1:H1,-0.5)'
  $sheet.Range("U1:U$rows").Formula2 = '=XIRR(INDEX(A1:H1,SEQUENCE(1,COUNT(A1:H1))),INDEX(J1:Q1,SEQUENCE(1,COUNT(A1:H1))))'
  $sheet.Range("V1:V$rows").Formula2 = '=RATE(COUNT(A1:H1)*4,B1/10,A1,C1)'
  $sheet.Range("W1:W$rows").Formula2 = '=XIRR(A1:C1,J1:L1)'
  $book.SaveAs("$Work\cashflows.xlsx", 51)
  $book.Close($false)
} finally { $excel.Quit(); [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel); $book = $sheet = $excel = $null; [GC]::Collect(); [GC]::WaitForPendingFinalizers() }
