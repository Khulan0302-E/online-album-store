// Захиалгад QPay нэхэмжлэх (QR) үүсгэнэ. Botxon gateway-ээр дамжина.
// Frontend: supabase.functions.invoke('create-invoice', { body: { orderId } })
import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const GATEWAY_URL = Deno.env.get('BOTXON_GATEWAY_URL') ?? 'https://botxon.chat'
const GATEWAY_KEY = Deno.env.get('BOTXON_GATEWAY_KEY')!

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// Frontend-д хэрэгтэй талбаруудыг л буцаана
function publicInvoice(invoice: Record<string, unknown>) {
  return {
    invoiceId: invoice.id,
    qrText: invoice.qrText ?? null,
    qrImage: invoice.qrImage ?? null,
    shortUrl: invoice.shortUrl ?? null,
    urls: invoice.urls ?? [],
    amount: invoice.amount,
  }
}

function gatewayMessage(status: number) {
  if (status === 401) return 'Төлбөрийн системийн түлхүүр буруу байна'
  if (status === 429) return 'Хэт олон хүсэлт илгээлээ. Түр хүлээгээд дахин оролдоно уу'
  return 'QPay нэхэмжлэх үүсгэж чадсангүй. Дахин оролдоно уу'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    // 1. Хэн дуудаж байгааг нэвтрэлтийн токеноор нь тодорхойлно
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ error: 'Нэвтэрсэн байх шаардлагатай' }, 401)

    const { orderId } = await req.json().catch(() => ({}))
    if (!orderId) return json({ error: 'orderId шаардлагатай' }, 400)

    // 2. Захиалгыг service_role-оор уншиж, эзэмшигч мөн эсэхийг шалгана
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
    const { data: order } = await admin
      .from('orders')
      .select('id, user_id, status, total')
      .eq('id', orderId)
      .maybeSingle()

    if (!order || order.user_id !== user.id) return json({ error: 'Захиалга олдсонгүй' }, 404)
    if (order.status !== 'pending') {
      return json({ error: 'Энэ захиалгыг төлөх боломжгүй', status: order.status }, 409)
    }

    // 3. Хүлээгдэж буй нэхэмжлэх аль хэдийн байвал шинээр үүсгэхгүй, хуучныг нь буцаана
    const { data: existing } = await admin
      .from('payments')
      .select('status, raw')
      .eq('order_id', orderId)
      .maybeSingle()
    if (existing?.status === 'pending' && existing.raw?.id) {
      return json(publicInvoice(existing.raw))
    }

    // 4. Дүнг database-ээс авна (frontend-ээс ирсэн дүнд итгэхгүй)
    const amount = Math.round(Number(order.total))
    const { data: profile } = await admin.from('profiles').select('full_name').eq('id', user.id).maybeSingle()

    const res = await fetch(`${GATEWAY_URL}/api/gateway/v1/invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GATEWAY_KEY}`,
      },
      body: JSON.stringify({
        amount,
        description: `Хөвөө захиалга #${String(orderId).slice(0, 8).toUpperCase()}`,
        orderRef: orderId,
        customerName: (profile?.full_name ?? '').slice(0, 100) || undefined,
      }),
    })

    if (!res.ok) {
      console.error('Botxon invoice error', res.status, await res.text())
      return json({ error: gatewayMessage(res.status) }, 502)
    }

    const invoice = await res.json()

    // 5. Нэхэмжлэхийг payments хүснэгтэд хадгална (захиалга бүрт нэг мөр)
    const { error } = await admin.from('payments').upsert(
      {
        order_id: orderId,
        provider: 'qpay',
        invoice_id: invoice.id,
        amount,
        status: 'pending',
        paid_at: null,
        raw: invoice,
      },
      { onConflict: 'order_id' },
    )
    if (error) throw error

    return json(publicInvoice(invoice))
  } catch (err) {
    console.error(err)
    return json({ error: 'Нэхэмжлэх үүсгэхэд алдаа гарлаа' }, 500)
  }
})
