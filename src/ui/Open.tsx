import type { Ref } from 'react'

/** The file input. It stays on the page while hidden, so that "Open another file" can use it. */
export function Open({ ref, shown, onFile }: { ref: Ref<HTMLInputElement>; shown: boolean; onFile: (file: File) => void }) {
  return (
    <div className={shown ? 'drop' : undefined} hidden={!shown}>
      <h2>Drop an Excel file here</h2>
      {/* The input itself has words of the browser's own, so only its label shows. */}
      <label>
        Choose a file
        <input
          ref={ref}
          className="vh"
          type="file"
          accept=".xlsx,.xlsm"
          onChange={(e) => {
            const file = e.target.files?.[0]
            // So that choosing the same file again counts as a choice.
            e.target.value = ''
            if (file) onFile(file)
          }}
        />
      </label>
      <p>It stays on this device. Nothing is uploaded.</p>
    </div>
  )
}
