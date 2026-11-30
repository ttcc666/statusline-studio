import { createContext } from 'react'

// null is the global scope. Each mounted workspace keeps one immutable scope.
export const ControlScopeContext = createContext<string | null>(null)
export const ControlScopeLockContext = createContext<
  ((locked: boolean) => void) | null
>(null)
