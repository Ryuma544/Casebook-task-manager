import { createContext, useContext } from 'react'

// The desk's effective reduce-motion setting: Windows' own value until the
// desk switch is used, then the switch's choice. Every animated part reads
// this one value, so no view can quietly overrule an explicit choice by
// asking the OS again.
const ReduceMotionContext = createContext(false)

export function ReduceMotionProvider({ value, children }) {
  return <ReduceMotionContext.Provider value={value}>{children}</ReduceMotionContext.Provider>
}

export function useReduceMotion() {
  return useContext(ReduceMotionContext)
}
