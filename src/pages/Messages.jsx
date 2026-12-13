import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { FiArrowLeft, FiMessageCircle, FiSend } from 'react-icons/fi'
import { supabase } from '../lib/supabase'
import { formatDate, getErrorMessage } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import CoverImage from '../components/ui/CoverImage'
import Spinner, { PageSpinner } from '../components/ui/Spinner'
import { EmptyState, ErrorState } from '../components/ui/States'

const LIST_SELECT =
  'id, product_id, product_title, product_cover, buyer_id, seller_id, buyer_name, seller_name, last_message_at, messages(body, sender_id, created_at)'

function timeLabel(value) {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString('mn-MN', { hour: '2-digit', minute: '2-digit' })
  }
  return formatDate(value)
}

function otherName(conversation, userId) {
  return conversation.buyer_id === userId
    ? conversation.seller_name || 'Зарагч'
    : conversation.buyer_name || 'Худалдан авагч'
}

function ConversationList({ conversations, activeId, unreadByConversation, userId }) {
  return (
    <ul className="divide-y divide-line">
      {conversations.map((c) => {
        const last = c.messages[0]
        const unread = unreadByConversation[c.id] ?? 0
        const isSeller = c.seller_id === userId
        return (
          <li key={c.id}>
            <Link
              to={`/messages/${c.id}`}
              className={`flex gap-3 p-4 transition hover:bg-brand/5 ${activeId === c.id ? 'bg-brand/10' : ''}`}
            >
              <CoverImage src={c.product_cover} alt="" className="h-12 w-12 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className={`truncate text-sm ${unread ? 'font-bold' : 'font-semibold'}`}>{otherName(c, userId)}</p>
                  <span className="shrink-0 text-[11px] text-muted">{timeLabel(c.last_message_at)}</span>
                </div>
                <p className="truncate text-xs text-soft">
                  {isSeller ? 'Таны зар' : 'Зар'}: {c.product_title}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <p className={`truncate text-xs ${unread ? 'font-semibold text-cream' : 'text-muted'}`}>
                    {last ? `${last.sender_id === userId ? 'Та: ' : ''}${last.body}` : 'Мессеж алга'}
                  </p>
                  {unread > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[11px] font-bold text-white">
                      {unread}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function ChatPanel({ conversation, userId, onSent }) {
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef(null)
  const id = conversation.id

  const markRead = useCallback(async () => {
    await supabase.rpc('mark_conversation_read', { p_conversation_id: id })
    window.dispatchEvent(new Event('messages:read'))
  }, [id])

  const load = useCallback(async () => {
    const { data, error: apiError } = await supabase
      .from('messages')
      .select('id, sender_id, body, created_at, read_at')
      .eq('conversation_id', id)
      .order('created_at')
      .order('id')
    setLoading(false)
    if (apiError) {
      setError(getErrorMessage(apiError))
      return
    }
    setError(null)
    setMessages(data)
    if (data.some((m) => m.sender_id !== userId && !m.read_at)) markRead()
  }, [id, userId, markRead])

  useEffect(() => {
    setLoading(true)
    setMessages([])
    load()

    const channel = supabase
      .channel(`conversation-${id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        (payload) => {
          setMessages((prev) => (prev.some((m) => m.id === payload.new.id) ? prev : [...prev, payload.new]))
          if (payload.new.sender_id !== userId) markRead()
          onSent()
        },
      )
      .subscribe()
    // Realtime ажиллахгүй үед ч шинэ мессеж ирнэ
    const timer = setInterval(load, 15000)

    return () => {
      supabase.removeChannel(channel)
      clearInterval(timer)
    }
  }, [id])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  const send = async (e) => {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setSending(true)
    const { data, error: apiError } = await supabase
      .from('messages')
      .insert({ conversation_id: id, body })
      .select('id, sender_id, body, created_at, read_at')
      .single()
    setSending(false)
    if (apiError) {
      toast.error(getErrorMessage(apiError))
      return
    }
    setText('')
    setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]))
    onSent()
  }

  const isSeller = conversation.seller_id === userId

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-line p-4">
        <Link to="/messages" className="p-1 text-muted hover:text-cream md:hidden" aria-label="Буцах">
          <FiArrowLeft className="h-5 w-5" />
        </Link>
        <CoverImage src={conversation.product_cover} alt="" className="h-11 w-11 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{otherName(conversation, userId)}</p>
          {conversation.product_id ? (
            <Link to={`/products/${conversation.product_id}`} className="block truncate text-xs text-soft hover:underline">
              {isSeller ? 'Таны зар' : 'Зар'}: {conversation.product_title}
            </Link>
          ) : (
            <p className="truncate text-xs text-muted">{conversation.product_title} (зар устсан)</p>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            {isSeller ? 'Мессеж алга байна.' : 'Зарагчид анхны мессежээ бичээрэй. Жишээ нь: «Сайн байна уу, энэ пянз байгаа юу?»'}
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === userId
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${
                    mine ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md bg-surface text-cream'
                  }`}
                >
                  <p className="whitespace-pre-line break-words">{m.body}</p>
                  <p className={`mt-1 text-right text-[10px] ${mine ? 'text-white/70' : 'text-muted'}`}>
                    {timeLabel(m.created_at)}
                    {mine && (m.read_at ? ' · Уншсан' : '')}
                  </p>
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={send} className="flex items-end gap-2 border-t border-line p-3">
        <textarea
          rows={1}
          maxLength={2000}
          className="input max-h-32 min-h-11 flex-1 resize-none"
          placeholder="Мессеж бичих…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send(e)
            }
          }}
          aria-label="Мессеж"
        />
        <button type="submit" className="btn btn-primary h-11 px-4" disabled={sending || !text.trim()} aria-label="Илгээх">
          {sending ? <Spinner className="h-4 w-4" /> : <FiSend />}
        </button>
      </form>
    </div>
  )
}

export default function Messages() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [conversations, setConversations] = useState([])
  const [unreadByConversation, setUnreadByConversation] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    const [convRes, unreadRes] = await Promise.all([
      supabase
        .from('conversations')
        .select(LIST_SELECT)
        .order('last_message_at', { ascending: false })
        .order('created_at', { referencedTable: 'messages', ascending: false })
        .limit(1, { referencedTable: 'messages' }),
      supabase.from('messages').select('conversation_id').is('read_at', null).neq('sender_id', user.id),
    ])
    setLoading(false)
    const apiError = convRes.error ?? unreadRes.error
    if (apiError) {
      setError(getErrorMessage(apiError))
      return
    }
    setError(null)
    // Зарагчид худалдан авагч бичээгүй хоосон яриа харагдахгүй
    setConversations(convRes.data.filter((c) => c.messages.length > 0 || c.buyer_id === user.id))
    const counts = {}
    unreadRes.data.forEach((m) => {
      counts[m.conversation_id] = (counts[m.conversation_id] ?? 0) + 1
    })
    setUnreadByConversation(counts)
  }, [user.id])

  useEffect(() => {
    load()
    const onRead = () => load()
    window.addEventListener('messages:read', onRead)
    const timer = setInterval(load, 30000)
    return () => {
      window.removeEventListener('messages:read', onRead)
      clearInterval(timer)
    }
  }, [load])

  const active = conversations.find((c) => c.id === id)

  useEffect(() => {
    if (!loading && id && !active && !error) {
      toast.error('Яриа олдсонгүй')
      navigate('/messages', { replace: true })
    }
  }, [loading, id, active, error])

  if (loading) return <PageSpinner />

  return (
    <div className="container-page py-10">
      <h1 className="mb-6 text-3xl font-bold">Мессеж</h1>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : conversations.length === 0 ? (
        <EmptyState
          icon={FiMessageCircle}
          title="Мессеж алга"
          message="Хуучин пянз, мерч сонирхвол зарын хуудаснаас «Зарагчид бичих» товч дарж холбогдоно."
          action={<Link to="/used" className="btn btn-primary">Хуучин бараа үзэх</Link>}
        />
      ) : (
        <div className="card grid h-[calc(100vh-12rem)] min-h-[28rem] overflow-hidden md:grid-cols-[20rem_1fr]">
          <aside className={`min-h-0 overflow-y-auto border-line md:border-r ${id ? 'hidden md:block' : ''}`}>
            <ConversationList
              conversations={conversations}
              activeId={id}
              unreadByConversation={unreadByConversation}
              userId={user.id}
            />
          </aside>
          <section className={`min-h-0 ${id ? '' : 'hidden md:flex md:items-center md:justify-center'}`}>
            {active ? (
              <ChatPanel key={active.id} conversation={active} userId={user.id} onSent={load} />
            ) : (
              <p className="text-sm text-muted">Зүүн талаас яриа сонгоно уу</p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
