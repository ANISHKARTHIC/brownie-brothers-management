import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ArrowLeft, Printer } from 'lucide-react'
import { supabase } from '@/lib/supabase/client'
import { ErrorNote } from '@/components/ui/ErrorNote'

type Account = { id: string; name: string; balance: number; created_at: string }
type Tx = { id: string; account_id: string; type: string; amount: number; remarks: string; created_at: string }
type Row = { key: string; date: string; description: string; credit: number; debit: number; balance: number }

const inr = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const isCredit = (t: string) => t === 'DEPOSIT' || t === 'INITIAL'

export function AccountStatement() {
  const navigate = useNavigate()
  const [accountId, setAccountId] = useState<string>('ALL')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['account_statement'],
    queryFn: async () => {
      const db = supabase as any
      const [a, t] = await Promise.all([
        db.from('store_accounts').select('id, name, balance, created_at').order('created_at', { ascending: true }),
        db.from('account_transactions').select('id, account_id, type, amount, remarks, created_at'),
      ])
      if (a.error) throw a.error
      if (t.error) throw t.error
      return { accounts: (a.data || []) as Account[], txs: (t.data || []) as Tx[] }
    },
  })

  const { rows, opening, closing } = useMemo(() => {
    const accounts = (data?.accounts ?? []).filter((a) => accountId === 'ALL' || a.id === accountId)
    const ids = new Set(accounts.map((a) => a.id))
    const nameOf = new Map((data?.accounts ?? []).map((a) => [a.id, a.name]))
    const txs = (data?.txs ?? []).filter((t) => ids.has(t.account_id))

    const net = txs.reduce((s, t) => s + (isCredit(t.type) ? 1 : -1) * Number(t.amount || 0), 0)
    const current = accounts.reduce((s, a) => s + Number(a.balance || 0), 0)
    // Balance not explained by transactions (e.g. opening balance set when the account was created)
    const opening = current - net

    const sorted = [...txs].sort((a, b) => a.created_at.localeCompare(b.created_at))
    let bal = opening
    const rows: Row[] = sorted.map((t) => {
      const amt = Number(t.amount || 0)
      const credit = isCredit(t.type) ? amt : 0
      const debit = credit ? 0 : amt
      bal += credit - debit
      return {
        key: t.id,
        date: t.created_at,
        description: accountId === 'ALL' ? `${t.remarks} (${nameOf.get(t.account_id) ?? 'Account'})` : t.remarks,
        credit,
        debit,
        balance: bal,
      }
    })
    return { rows, opening, closing: current }
  }, [data, accountId])

  const totalCredit = rows.reduce((s, r) => s + r.credit, 0)
  const totalDebit = rows.reduce((s, r) => s + r.debit, 0)

  if (isLoading) return <div className="p-6 text-sm text-gray-500">Loading statement…</div>
  if (error || !data) return <div className="p-4"><ErrorNote what="the statement" error={error} onRetry={() => refetch()} /></div>

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-4 pb-24 print:p-0 print:pb-0">
      <div className="flex items-center justify-between print:hidden">
        <button onClick={() => navigate('/accounts')} className="flex items-center gap-1.5 text-sm font-bold text-gray-600">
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
        <p className="text-xs text-gray-400">As of {format(new Date(), 'dd MMM yyyy, hh:mm a')}</p>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar print:hidden">
        {[{ id: 'ALL', name: 'All Accounts' }, ...data.accounts].map((a) => (
          <button
            key={a.id}
            onClick={() => setAccountId(a.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex-shrink-0 transition-colors ${
              accountId === a.id ? 'bg-[#f4e8d8] text-[#8b5a2b]' : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            {a.name}
          </button>
        ))}
      </div>
      <p className="hidden print:block text-sm text-gray-700">
        {accountId === 'ALL' ? 'All Accounts' : data.accounts.find((a) => a.id === accountId)?.name}
      </p>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-green-50 p-3">
          <p className="text-[11px] font-bold text-green-600">Money in</p>
          <p className="text-sm font-extrabold tabular-nums text-green-600">{inr(totalCredit)}</p>
        </div>
        <div className="rounded-2xl bg-red-50 p-3">
          <p className="text-[11px] font-bold text-red-500">Money out</p>
          <p className="text-sm font-extrabold tabular-nums text-red-500">{inr(totalDebit)}</p>
        </div>
        <div className="rounded-2xl bg-gray-100 p-3">
          <p className="text-[11px] font-bold text-gray-500">Balance</p>
          <p className="text-sm font-extrabold tabular-nums text-gray-900">{inr(closing)}</p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-3xl border border-gray-100 bg-white shadow-sm">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wide text-gray-400">
              <th className="p-3 font-bold">Date</th>
              <th className="p-3 font-bold">Description</th>
              <th className="p-3 text-right font-bold">In</th>
              <th className="p-3 text-right font-bold">Out</th>
              <th className="p-3 text-right font-bold">Balance</th>
            </tr>
          </thead>
          <tbody>
            {Math.abs(opening) > 0.004 && (
              <tr className="border-b border-gray-50 bg-gray-50/60">
                <td className="p-3" />
                <td className="p-3 italic text-gray-500">Opening balance</td>
                <td className="p-3" />
                <td className="p-3" />
                <td className="p-3 text-right font-bold tabular-nums text-gray-900">{inr(opening)}</td>
              </tr>
            )}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="p-6 text-center text-gray-500">No transactions yet.</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-gray-50 last:border-0">
                <td className="whitespace-nowrap p-3 text-gray-500">{format(new Date(r.date), 'dd MMM yy, hh:mm a')}</td>
                <td className="p-3 text-gray-900">{r.description}</td>
                <td className="p-3 text-right tabular-nums text-green-600">{r.credit ? inr(r.credit) : ''}</td>
                <td className="p-3 text-right tabular-nums text-red-500">{r.debit ? inr(r.debit) : ''}</td>
                <td className="p-3 text-right font-bold tabular-nums text-gray-900">{inr(r.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 font-extrabold">
              <td className="p-3" colSpan={2}>Closing balance</td>
              <td className="p-3 text-right tabular-nums">{inr(totalCredit)}</td>
              <td className="p-3 text-right tabular-nums">{inr(totalDebit)}</td>
              <td className="p-3 text-right tabular-nums">{inr(closing)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
