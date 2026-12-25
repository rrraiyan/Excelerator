import type { Overview } from '../types'
import { count } from './words'

/** The lists of one sheet. In a `big` file only the first rows were read. */
export function Lists({ lists, big }: { lists: Overview['lists']; big: boolean }) {
  return lists.map(({ ref, rows, columns, leftOut, table }) => (
    <div key={ref} className="held">
      <table>
        <thead>
          <tr>
            {/* Where a list that is not an Excel table ends is then not certain. */}
            <th>
              Column in this list of {big && !table && 'up to '}
              {count(rows, 'row')}
            </th>
            <th>What it holds</th>
            <th>Blanks</th>
          </tr>
        </thead>
        <tbody>
          {columns.map(({ name, blanks, holds, rough }, i) => (
            <tr key={i}>
              <th scope="row">{name}</th>
              <td>
                {holds}
                {rough && <small>Shown without its Excel format</small>}
              </td>
              <td>{blanks?.toLocaleString('en') ?? 'not counted'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {leftOut && <p className="small muted">Row {leftOut.replace(/^[A-Z]+/, '')} has one filled cell and is not counted.</p>}
    </div>
  ))
}
