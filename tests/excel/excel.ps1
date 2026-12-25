# Recalculates copies of workbooks in real Excel, as they are and after the changes listed by dump.ts.
# excel.ps1 -Work <folder with ID.xlsx copies and ID.ours.json> -Ids book1,book2
# Every workbook gets its own hidden Excel, opened read-only with macros, links and events off. Nothing is saved.
param([Parameter(Mandatory)][string]$Work, [string]$Ids)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Globalization; using System.Runtime.InteropServices; using System.Text;
public static class Cells {
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static void Text(StringBuilder b, string s) { b.Append('"'); foreach (char c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); } b.Append('"'); }
  static void One(StringBuilder b, object v) {
    if (v == null) b.Append("null");
    else if (v is int) b.Append("{\"error\":").Append((int)v).Append('}');
    else if (v is bool) b.Append((bool)v ? "true" : "false");
    else if (v is string) Text(b, (string)v);
    else b.Append(Convert.ToDouble(v).ToString("R", CultureInfo.InvariantCulture));
  }
  // [row, col, value] for every cell that is not empty.
  public static string Dump(object block, int row, int col) {
    var b = new StringBuilder("["); bool first = true;
    var a = block as object[,];
    if (a == null) { if (block != null) { b.Append('[').Append(row).Append(',').Append(col).Append(','); One(b, block); b.Append(']'); } return b.Append(']').ToString(); }
    for (int r = a.GetLowerBound(0); r <= a.GetUpperBound(0); r++) for (int c = a.GetLowerBound(1); c <= a.GetUpperBound(1); c++) {
      if (a[r, c] == null) continue; if (!first) b.Append(','); first = false;
      b.Append('[').Append(row + r - a.GetLowerBound(0)).Append(',').Append(col + c - a.GetLowerBound(1)).Append(','); One(b, a[r, c]); b.Append(']');
    }
    return b.Append(']').ToString();
  }
}
'@
function Read-Values($Book) {
  $parts = foreach ($sheet in $Book.Worksheets) {
    $used = $sheet.UsedRange
    '[' + (ConvertTo-Json ([string]$sheet.Name) -Compress) + ',' + [Cells]::Dump($used.Value2, $used.Row, $used.Column) + ']'
  }
  '[' + ($parts -join ',') + ']'
}
foreach ($id in $Ids.Split(',')) {
  $excel = $null; $book = $null; $ownPid = [uint32]0
  try {
    $ours = [IO.File]::ReadAllText("$Work\$id.ours.json") | ConvertFrom-Json
    $excel = New-Object -ComObject Excel.Application
    [void][Cells]::GetWindowThreadProcessId([IntPtr]$excel.Hwnd, [ref]$ownPid)
    [IO.File]::AppendAllText("$Work\pids.$PID.txt", "$ownPid`n")
    $excel.Visible = $false; $excel.DisplayAlerts = $false; $excel.EnableEvents = $false; $excel.AskToUpdateLinks = $false; $excel.AutomationSecurity = 3
    $source = (Get-ChildItem "$Work\$id.xls*")[0].FullName
    $book = $excel.Workbooks.Open($source, 0, $true)
    $excel.Calculation = -4135   # manual, so that each calculation below is one we asked for
    $excel.CalculateFullRebuild()
    $steps = @(Read-Values $book)
    foreach ($change in $ours.changes) {
      $cell = $book.Worksheets.Item([string]$change.ref.sheet).Cells.Item([int]$change.ref.row, [int]$change.ref.col)
      if ($cell.Worksheet.ProtectContents) { $steps += 'null'; continue }
      $cell.Value2 = [double]$change.to
      $excel.CalculateFull()
      $steps += Read-Values $book
      $cell.Value2 = [double]$change.from
    }
    [IO.File]::WriteAllText("$Work\$id.excel.json", '[' + ($steps -join ',') + ']')
    "$id ok"
  } catch { "$id FAILED at line $($_.InvocationInfo.ScriptLineNumber): $(($_.Exception.Message -replace '[A-Za-z]:\\\S+','<path>'))" }
  finally {
    if ($book) { try { $book.Close($false) } catch {} }
    if ($excel) { try { $excel.Quit() } catch {}; [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel) }
    $book = $cell = $excel = $null; [GC]::Collect(); [GC]::WaitForPendingFinalizers()
    # Only the Excel started above.
    if ($ownPid) { $p = Get-Process -Id $ownPid -ErrorAction SilentlyContinue; if ($p -and -not $p.WaitForExit(5000)) { $p.Kill() } }
  }
}
