import type { Sample } from '@/core/types'
import { formatFerryNote } from './status'

export interface FerryNoteProps {
  samples: readonly Sample[]
}

export function FerryNote({ samples }: FerryNoteProps) {
  const note = formatFerryNote(samples)
  if (!note) return null

  return (
    <p className="text-xs leading-snug text-muted-foreground">
      {note}
    </p>
  )
}
