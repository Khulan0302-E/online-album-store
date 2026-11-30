import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { FiCreditCard, FiExternalLink, FiRefreshCw } from 'react-icons/fi'
import { QRCodeSVG } from 'qrcode.react'
import { supabase } from '../../lib/supabase'
import { formatPrice } from '../../lib/format'
import Spinner from '../ui/Spinner'

const POLL_MS = 5000
const MAX_POLLS = 120 // 5 сек × 120 = 10 минут

// Edge Function-ийн алдааны хариунаас мессежийг гаргаж авна
async function functionError(error) {
  try {
    const body = await error.context?.json()
    if (body?.error) return body.error
  } catch {
    // хариу JSON биш
  }
  return 'Төлбөрийн системтэй холбогдож чадсангүй'
}

// Botxon qrImage-ийг заримдаа data: угтваргүй base64 хэлбэрээр буцаадаг
function toImageSrc(image) {
  if (!image) return null
  return image.startsWith('data:') ? image : `data:image/png;base64,${image}`
}

function fromRaw(raw) {
  return {
    invoiceId: raw.id,
    qrText: raw.qrText ?? null,
    qrImage: raw.qrImage ?? null,
    shortUrl: raw.shortUrl ?? null,
    urls: raw.urls ?? [],
    amount: raw.amount,
  }
}

export default function PaymentPanel({ order, onPaid }) {
  const [invoice, setInvoice] = useState(null)
  const [creating, setCreating] = useState(false)
  const [checking, setChecking] = useState(false)
  const [polling, setPolling] = useState(false)
  const pollCount = useRef(0)
  const onPaidRef = useRef(onPaid)
  onPaidRef.current = onPaid

  // Өмнө нь үүсгэсэн, хүлээгдэж буй нэхэмжлэх байвал QR-ийг нь шууд харуулна
  useEffect(() => {
    supabase
      .from('payments')
      .select('status, raw')
      .eq('order_id', order.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.status === 'pending' && data.raw?.id) {
          setInvoice(fromRaw(data.raw))
          setPolling(true)
        }
      })
  }, [order.id])

  const checkPayment = useCallback(
    async (manual = false) => {
      if (manual) setChecking(true)
      const { data, error } = await supabase.functions.invoke('check-payment', { body: { orderId: order.id } })
      if (manual) setChecking(false)

      if (error) {
        if (manual) toast.error(await functionError(error))
        return
      }
      if (data.status === 'paid') {
        setPolling(false)
        toast.success('Төлбөр амжилттай төлөгдлөө')
        onPaidRef.current()
      } else if (data.status === 'failed') {
        setPolling(false)
        setInvoice(null)
        toast.error('Төлбөр амжилтгүй боллоо. Дахин оролдоно уу')
      } else if (manual) {
        toast('Төлбөр хараахан төлөгдөөгүй байна')
      }
    },
    [order.id],
  )

  // QR харагдаж байх хугацаанд 5 секунд тутам төлбөрийг шалгана
  useEffect(() => {
    if (!polling) return
    pollCount.current = 0
    const timer = setInterval(() => {
      pollCount.current += 1
      if (pollCount.current > MAX_POLLS) {
        setPolling(false)
        return
      }
      checkPayment()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [polling, checkPayment])

  const createInvoice = async () => {
    setCreating(true)
    const { data, error } = await supabase.functions.invoke('create-invoice', { body: { orderId: order.id } })
    setCreating(false)

    if (error) {
      toast.error(await functionError(error))
      return
    }
    setInvoice(data)
    setPolling(true)
  }

  if (!invoice) {
    return (
      <button type="button" className="btn btn-primary mt-6 w-full" onClick={createInvoice} disabled={creating}>
        {creating ? <Spinner className="h-4 w-4" /> : <FiCreditCard />}
        QPay-ээр төлөх
      </button>
    )
  }

  return (
    <div className="mt-6 flex flex-col items-center gap-4 rounded-2xl border border-line bg-ink p-5 text-center">
      <p className="text-sm font-semibold">QPay-ээр төлөх</p>

      {invoice.qrText ? (
        <div className="rounded-xl border border-line bg-white p-3" role="img" aria-label="QPay QR код">
          <QRCodeSVG value={invoice.qrText} size={192} level="M" />
        </div>
      ) : invoice.qrImage ? (
        <img src={toImageSrc(invoice.qrImage)} alt="QPay QR код" className="h-52 w-52 rounded-xl border border-line bg-white p-2" />
      ) : (
        <p className="text-sm text-muted">QR код ирсэнгүй. Доорх холбоосоор төлнө үү.</p>
      )}

      <p className="text-lg font-bold">{formatPrice(invoice.amount ?? order.total)}</p>
      <p className="text-xs text-muted">Банкны аппаараа QR кодыг уншуулна уу. Төлбөр төлөгдмөгц автоматаар шинэчлэгдэнэ.</p>

      {invoice.urls.length > 0 && (
        <div className="grid w-full grid-cols-3 gap-2 md:hidden">
          {invoice.urls.map((bank) => (
            <a key={bank.name} href={bank.link} className="flex flex-col items-center gap-1 rounded-xl border border-line p-2 text-[11px] hover:border-soft">
              {bank.logo && <img src={bank.logo} alt="" className="h-8 w-8 rounded-lg" />}
              <span className="line-clamp-1">{bank.name}</span>
            </a>
          ))}
        </div>
      )}

      {invoice.shortUrl && (
        <a href={invoice.shortUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm text-soft hover:underline">
          QPay хуудсаар төлөх <FiExternalLink />
        </a>
      )}

      <div className="flex items-center gap-2 text-xs text-muted">
        {polling && <Spinner className="h-3 w-3" />}
        {polling ? 'Төлбөр хүлээж байна…' : 'Автомат шалгалт зогссон'}
      </div>

      <button type="button" className="btn btn-ghost btn-sm" onClick={() => checkPayment(true)} disabled={checking}>
        {checking ? <Spinner className="h-3 w-3" /> : <FiRefreshCw />}
        Төлбөр шалгах
      </button>
    </div>
  )
}
