import { useQuery } from '@tanstack/react-query'
import { request } from '../../api/client'
import { requestAll } from '../../api/lists'
import { moneySchema, officerSchema, reportSchema, viewpointSchema, workSchema } from './model'

const base = (id: string) => `/works/${encodeURIComponent(id)}`

export const useWork = (id: string) => useQuery({ queryKey: ['work', id], queryFn: ({ signal }) => request(base(id), { schema: workSchema, signal }) })
export const useMoney = (id: string) => useQuery({ queryKey: ['work', id, 'money'], queryFn: ({ signal }) => request(`${base(id)}/money`, { schema: moneySchema, signal }) })
export const useOfficers = (id: string) => useQuery({ queryKey: ['work', id, 'officers'], queryFn: ({ signal }) => requestAll(`${base(id)}/officers`, officerSchema, signal) })
export const useReports = (id: string) => useQuery({ queryKey: ['work', id, 'reports'], queryFn: ({ signal }) => requestAll(`${base(id)}/reports`, reportSchema, signal) })
export const useViewpoints = (id: string) => useQuery({ queryKey: ['work', id, 'viewpoints'], queryFn: ({ signal }) => requestAll(`${base(id)}/viewpoints`, viewpointSchema, signal) })

/** What a saved action may have changed. */
export const workKeys = (id: string) => [['work', id], ['habitation'], ['atlas']]
export const actionPaths = {
  addIssue: (workId: string) => `${base(workId)}/issues`,
  closeIssue: (issueId: string) => `/issues/${encodeURIComponent(issueId)}/close`,
  handover: (workId: string) => `${base(workId)}/handover`,
}
