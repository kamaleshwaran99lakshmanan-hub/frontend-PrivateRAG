/** A passage the document viewer should open and highlight. */
export interface ViewerTarget {
  docId: string
  charRange: [number, number]
}
