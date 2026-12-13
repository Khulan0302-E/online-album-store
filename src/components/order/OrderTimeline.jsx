import { FiCheck, FiX } from 'react-icons/fi'
import { formatDate } from '../../lib/format'

// Захиалгын явц: Захиалсан → Төлөгдсөн → Хүргэгдсэн (эсвэл Цуцлагдсан)
export default function OrderTimeline({ order }) {
  if (order.status === 'cancelled') {
    return (
      <div className="flex items-center gap-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        <FiX className="h-5 w-5 shrink-0" />
        <span>
          Захиалга цуцлагдсан{order.cancelled_at ? ` · ${formatDate(order.cancelled_at)}` : ''}. Бараа нөөцөд буцаж нэмэгдсэн.
        </span>
      </div>
    )
  }

  const steps = [
    { label: 'Захиалсан', date: order.created_at, hint: 'Захиалга үүсч, бараа танд нөөцлөгдсөн' },
    { label: 'Төлөгдсөн', date: order.paid_at, hint: 'QPay төлбөр баталгаажмагц автоматаар шилжинэ' },
    { label: 'Хүргэгдсэн', date: order.delivered_at, hint: 'Бараагаа хүлээн авмагц Хөвөө тэмдэглэнэ' },
  ]
  const doneCount = steps.filter((s) => s.date).length

  return (
    <ol className="grid gap-4 sm:grid-cols-3">
      {steps.map((step, i) => {
        const done = Boolean(step.date)
        const current = i === doneCount
        return (
          <li key={step.label} className="flex gap-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                done ? 'bg-brand text-white' : current ? 'border-2 border-brand text-brand' : 'border border-line text-muted'
              }`}
            >
              {done ? <FiCheck /> : i + 1}
            </span>
            <span className="flex flex-col">
              <span className={`text-sm font-semibold ${done || current ? '' : 'text-muted'}`}>{step.label}</span>
              <span className="text-xs text-muted">{done ? formatDate(step.date) : step.hint}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
