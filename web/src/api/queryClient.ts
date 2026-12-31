import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './errors'

const mayPass = (error: Error) => error instanceof ApiError && ['unreachable', 'server'].includes(error.kind)

// Each signed-in user gets a new one, so nothing loaded for one person can be shown to the next.
export const createQueryClient = () => new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: 'always', // offline: fail and say so, instead of waiting for ever
      retry: (count, error) => count < 1 && mayPass(error),
      staleTime: 30_000,
    },
    mutations: { networkMode: 'always', retry: false },
  },
})
