# Has real Excel write a workbook with one formula per line of functions.txt, for dump.ts and excel.ps1 to check.
# functions.ps1 -Work <folder>
param([Parameter(Mandatory)][string]$Work)
$ErrorActionPreference = 'Stop'
$columns = @{
  A = 3, 1, 4, 1.5, 9, 2.6, 5, 3.5, 8, 9.7, 9, 3
  B = 2, 7, 1, 8, 2, 8, 1, 8, 2, 8, 4, 5
  C = 'apple', 'Banana', 'cherry pie', 'date', 'Elder', 'fig', $null, 'grape', 'apple', 'kiwi', 'lemon', 'mango'
  D = 45306, 45380, 45457, 45536, 45611, 45700
  E = -1000, 200, 300, 400, 250, 150
  F = 0.12, 0.25, 0.5
  G = 12, 5, 8, 3, 1, 2, 4, 6, 7, 9, 10, 11
  H = $true, $false, $true, $true
  J = 'Item', 'pen', 'ink', 'pad', 'cap'
  K = 'Qty', 3, 1, 5, 4
  L = 'Price', 10, 20, 15, 30
  N = 'Qty', '>2', $null, 'Item', 'ink'
  P = 'any', '=L2>12'
  Q = 1, 3, 5, 7, 9, 11
  R = 10, 30, 50, 70, 90, 110
}
$excel = New-Object -ComObject Excel.Application
try {
  $excel.Visible = $false; $excel.DisplayAlerts = $false
  $book = $excel.Workbooks.Add()
  $data = $book.Worksheets.Item(1); $data.Name = 'Data'
  $main = $book.Worksheets.Add([Type]::Missing, $data); $main.Name = 'Main'
  # Typed in as text, so that Excel itself turns it into a number, a true/false or a formula.
  foreach ($c in $columns.Keys) {
    for ($r = 0; $r -lt $columns[$c].Count; $r++) {
      if ($null -ne $columns[$c][$r]) { $data.Range("$c$($r + 1)").Formula2 = [string]$columns[$c][$r] }
    }
  }
  $data.Range('T1').Formula2 = '=FILTER(A1:A12,B1:B12>2)'
  # 14 rows apart, so that results that fill several cells have room.
  $row = 1
  foreach ($formula in [IO.File]::ReadAllLines("$PSScriptRoot\functions.txt")) {
    try { $main.Range("B$row").Formula2 = "=$formula" } catch { "Excel does not accept: $formula" }
    $row += 14
  }
  $book.SaveAs("$Work\functions.xlsx", 51)
  $book.Close($false)
} finally { $excel.Quit(); [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel); $book = $data = $main = $cell = $excel = $null; [GC]::Collect(); [GC]::WaitForPendingFinalizers() }
