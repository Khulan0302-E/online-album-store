// Polling буюу нөөц арга: webhook алдагдсан ч төлбөрийг Botxon-оос шууд шалгана.
// Frontend: supabase.functions.invoke('check-payment', { body: { orderId } })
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ error: 'Нэвтэрсэн байх шаардлагатай' }, 401)

    const { orderId } = await req.json().catch(() => ({}))
    if (!orderId) return json({ error: 'orderId шаардлагатай' }, 400)

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
    const { data: order } = await admin
      .from('orders')
      .select('id, user_id, status')
      .eq('id', orderId)
      .maybeSingle()
    if (!order || order.user_id !== user.id) return json({ error: 'Захиалга олдсонгүй' }, 404)

    // Аль хэдийн төлөгдсөн (эсвэл цуцлагдсан) бол Botxon руу хандах шаардлагагүй
    if (order.status !== 'pending') return json({ status: order.status })

    const { data: payment } = await admin
      .from('payments')
      .select('invoice_id')
      .eq('order_id', orderId)
      .maybeSingle()
    if (!payment?.invoice_id) return json({ status: 'pending' })

    // Төлбөрийн эцсийн үнэн: GET /invoices/{id}
    const res = await fetch(`${GATEWAY_URL}/api/gateway/v1/invoices/${payment.invoice_id}`, {
      headers: { Authorization: `Bearer ${GATEWAY_KEY}` },
    })
    if (!res.ok) {
      console.error('Botxon check error', res.status, await res.text())
      return json({ status: 'pending' })
    }
    const invoice = await res.json()

    if (invoice.status === 'paid') {
      const { error } = await admin.rpc('mark_order_paid', {
        p_order_id: orderId,
        p_provider: 'qpay',
        p_invoice_id: payment.invoice_id,
        p_amount: invoice.amount,
        p_raw: invoice,
      })
      if (error) {
        console.error('mark_order_paid failed', error.message)
        return json({ error: 'Төлбөрийн дүн захиалгатай таарахгүй байна' }, 409)
      }
      return json({ status: 'paid' })
    }

    if (invoice.status === 'failed') {
      await admin.from('payments').update({ status: 'failed' }).eq('order_id', orderId)
      return json({ status: 'failed' })
    }

    return json({ status: 'pending' })
  } catch (err) {
    console.error(err)
    return json({ error: 'Төлбөр шалгахад алдаа гарлаа' }, 500)
  }
})
