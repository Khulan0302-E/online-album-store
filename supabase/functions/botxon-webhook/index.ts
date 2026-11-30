// Botxon төлбөр төлөгдөхөд энэ URL руу POST хийнэ.
// Deploy хийхдээ JWT шалгалтыг унтраана: --no-verify-jwt
// Webhook URL: https://<project-ref>.supabase.co/functions/v1/botxon-webhook
import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const WEBHOOK_SECRET = Deno.env.get('BOTXON_WEBHOOK_SECRET')!

const encoder = new TextEncoder()

// HMAC-SHA256 гарын үсгийг hex хэлбэрээр тооцоолно
async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body))
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Тогтмол хугацаат харьцуулалт: таарахгүй тэмдэгтийн байрлалаас хамаарч хурд нь өөрчлөгдөхгүй
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  // 1. Гарын үсгийг JSON.parse-аас ӨМНӨ, түүхий (raw) body дээр шалгана
  const raw = await req.text()
  const signature = req.headers.get('x-botxon-signature') ?? ''
  const expected = `sha256=${await hmacHex(WEBHOOK_SECRET, raw)}`
  if (!safeEqual(signature, expected)) {
    return new Response('bad signature', { status: 401 })
  }

  let event
  try {
    event = JSON.parse(raw)
  } catch {
    return new Response('bad json', { status: 400 })
  }

  if (event.event !== 'invoice.paid') return Response.json({ ok: true })

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

  // 2. Нэхэмжлэх нь манай database-д байгаа, захиалгатайгаа таарч байгааг шалгана
  const { data: payment } = await admin
    .from('payments')
    .select('order_id')
    .eq('invoice_id', event.invoiceId)
    .maybeSingle()

  if (!payment || payment.order_id !== event.orderRef) {
    console.error('Unknown invoice', event.invoiceId, event.orderRef)
    return Response.json({ ok: true })
  }

  // 3. mark_order_paid(): дүнг захиалгын дүнтэй тулгаж, төлөвийг paid болгоно.
  //    Давхар ирсэн webhook-ийг тоохгүй (idempotent).
  const { error } = await admin.rpc('mark_order_paid', {
    p_order_id: payment.order_id,
    p_provider: 'qpay',
    p_invoice_id: event.invoiceId,
    p_amount: event.amount,
    p_raw: event,
  })
  if (error) console.error('mark_order_paid failed', error.message)

  // Botxon 8 секундын дотор 2xx хариу хүлээдэг
  return Response.json({ ok: true })
})
