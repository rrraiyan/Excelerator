import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import { makeXlsx } from './make'

test('writes sheets in order, cells by row and column, with stored results', () => {
  const zip = unzipSync(
    makeXlsx([
      { name: 'Inputs', cells: { B1: { value: 21 }, A1: { value: 'a < b & "c"' } } },
      { name: 'R&D', cells: { B1: { formula: 'Inputs!B1*2', value: 42 }, A2: { value: true }, C1: { formula: '1/0', value: { error: '#DIV/0!' } } } },
    ]),
  )
  const xml = (path: string) => strFromU8(zip[path]!)

  expect(xml('xl/workbook.xml')).toContain('<sheet name="Inputs" sheetId="1" r:id="rId1"/><sheet name="R&amp;D" sheetId="2" r:id="rId2"/>')
  expect(xml('xl/worksheets/sheet1.xml')).toContain(
    '<row r="1"><c r="A1" t="inlineStr"><is><t xml:space="preserve">a &lt; b &amp; &quot;c&quot;</t></is></c><c r="B1"><v>21</v></c></row>',
  )
  expect(xml('xl/worksheets/sheet2.xml')).toContain(
    '<row r="1"><c r="B1"><f>Inputs!B1*2</f><v>42</v></c><c r="C1" t="e"><f>1/0</f><v>#DIV/0!</v></c></row><row r="2"><c r="A2" t="b"><v>1</v></c></row>',
  )
})
