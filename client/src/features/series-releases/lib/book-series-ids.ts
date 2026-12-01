import type { BookCard } from '@bookorbit/types'

export type BookSeriesRef = Pick<BookCard, 'seriesId' | 'seriesMemberships'>

/** A book can sit in several series; its release marks follow every one of them. */
export function bookSeriesIds(book: BookSeriesRef | null | undefined): (number | null | undefined)[] {
  if (!book) return []
  return [book.seriesId, ...(book.seriesMemberships ?? []).map((membership) => membership.seriesId)]
}
