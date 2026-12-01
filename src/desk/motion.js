// The desk's single reduce-motion decision. Windows' value is followed until
// the switch is used; after that the stored choice wins, so an explicit answer
// is never partly overridden by the operating system.
export function resolveReduceMotion(choice, osValue) {
  return choice == null ? Boolean(osValue) : Boolean(choice)
}

// Older builds saved Windows' own reading in `reduceMotion` as though it were
// a desk choice. Carry a definite "on" over as one; an "off" was just the OS at
// that moment, so it drops back to following Windows rather than freezing that
// reading into the desk.
export function carryLegacyReduceMotion(prefs) {
  if (prefs.reduceMotion === true && prefs.reduceMotionChoice == null) {
    prefs.reduceMotionChoice = true
  }
  delete prefs.reduceMotion
  return prefs
}
