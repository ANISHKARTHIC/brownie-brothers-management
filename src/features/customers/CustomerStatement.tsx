import { useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ArrowLeft, Printer } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { ErrorNote } from '@/components/ui/ErrorNote'

type Entry = {
  id: string
  amount: number
  description: string
  is_settled: boolean
  settled_at: string | null
  created_at: string
}

type Row = {
  key: string
  date: string
  description: string
  debit: number
  credit: number
  balance: number
}

const inr = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function CustomerStatement() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['customer_statement', id],
    queryFn: async () => {
      const db = supabase as any
      const [c, e] = await Promise.all([
        db.from('customers').select('name, phone').eq('id', id!).single(),
        db.from('customer_outstanding').select('*').eq('customer_id', id!),
      ])
      if (c.error) throw c.error
      if (e.error) throw e.error
      return { customer: c.data as { name: string; phone: string | null }, entries: (e.data || []) as Entry[] }
    },
    enabled: !!id,
  })

  const rows = useMemo<Row[]>(() => {
    const events: Omit<Row, 'balance'>[] = []
    for (const e of data?.entries ?? []) {
      const amt = Number(e.amount || 0)
      events.push({ key: e.id + 'd', date: e.created_at, description: e.description, debit: amt, credit: 0 })
      if (e.is_settled) {
        events.push({
          key: e.id + 'c',
          date: e.settled_at || e.created_at,
          description: `Payment received – ${e.description}`,
          debit: 0,
          credit: amt,
        })
      }
    }
    // chronological; on equal time, charge before payment
    events.sort((a, b) => a.date.localeCompare(b.date) || b.debit - a.debit)
    let bal = 0
    return events.map((r) => ({ ...r, balance: (bal += r.debit - r.credit) }))
  }, [data])

  const totalDebit = rows.reduce((s, r) => s + r.debit, 0)
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0)
  const closing = totalDebit - totalCredit

  if (isLoading) return <div className="p-6 text-sm text-gray-500">Loading statement…</div>
  if (error || !data) return <ErrorNote what="the statement" error={error} onRetry={() => refetch()} />

  return (
    <div className="space-y-4 pb-24 print:pb-0">
      <div className="flex items-center justify-between print:hidden">
        <button
          onClick={() => navigate(`/customers/${id}`)}
          aria-label="Back to customer"
          className="flex items-center gap-1.5 text-sm font-bold text-gray-600"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <button
          onClick={() => window.print()}
          className="flex items-center gap-1.5 rounded-2xl bg-[#8b5a2b] px-4 py-2 text-xs font-bold text-white active:scale-95"
        >
          <Printer className="h-4 w-4" /> Print / Save PDF
        </button>
      </div>

      <div>
        <h1 className="text-xl font-extrabold text-gray-900">Account Statement</h1>
        <p className="text-sm text-gray-600">
          {data.customer.name}
          {data.customer.phone ? ` · ${data.customer.phone}` : ''}
        </p>
        <p className="text-xs text-gray-400">As of {format(new Date(), 'dd MMM yyyy, hh:mm a')}</p>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-orange-50 p-3">
          <p className="text-[11px] font-bold text-orange-500">Charged</p>
          <p className="text-sm font-extrabold tabular-nums text-orange-600">{inr(totalDebit)}</p>
        </div>
        <div className="rounded-2xl bg-green-50 p-3">
          <p className="text-[11px] font-bold text-green-600">Paid</p>
          <p className="text-sm font-extrabold tabular-nums text-green-600">{inr(totalCredit)}</p>
        </div>
        <div className="rounded-2xl bg-gray-100 p-3">
          <p className="text-[11px] font-bold text-gray-500">Balance</p>
          <p className="text-sm font-extrabold tabular-nums text-gray-900">{inr(closing)}</p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-3xl border border-gray-100 bg-white p-6 text-center text-sm text-gray-500">
          No transactions yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-3xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wide text-gray-400">
                <th className="p-3 font-bold">Date</th>
                <th className="p-3 font-bold">Description</th>
                <th className="p-3 text-right font-bold">Charged</th>
                <th className="p-3 text-right font-bold">Paid</th>
                <th className="p-3 text-right font-bold">Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-gray-50 last:border-0">
                  <td className="whitespace-nowrap p-3 text-gray-500">{format(new Date(r.date), 'dd MMM yy, hh:mm a')}</td>
                  <td className="p-3 text-gray-900">{r.description}</td>
                  <td className="p-3 text-right tabular-nums text-orange-600">{r.debit ? inr(r.debit) : ''}</td>
                  <td className="p-3 text-right tabular-nums text-green-600">{r.credit ? inr(r.credit) : ''}</td>
                  <td className="p-3 text-right font-bold tabular-nums text-gray-900">{inr(r.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-gray-50 font-extrabold">
                <td className="p-3" colSpan={2}>Closing balance</td>
                <td className="p-3 text-right tabular-nums">{inr(totalDebit)}</td>
                <td className="p-3 text-right tabular-nums">{inr(totalCredit)}</td>
                <td className="p-3 text-right tabular-nums">{inr(closing)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}
