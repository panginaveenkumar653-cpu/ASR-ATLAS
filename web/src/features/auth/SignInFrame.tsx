import type { ReactNode } from 'react'

export default function SignInFrame({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-sm px-4 pt-[12vh] pb-8">
      <p className="mb-5 leading-tight"><strong className="text-lg text-brand">ASR ATLAS</strong><br /><span className="text-muted">ITDA Paderu</span></p>
      {children}
    </main>
  )
}
