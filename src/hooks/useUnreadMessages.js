import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Нөгөө хүний илгээсэн, уншаагүй мессежийн тоо (navbar-ын тэмдэглэгээнд)
export default function useUnreadMessages(userId) {
  const [count, setCount] = useState(0)
  const location = useLocation()

  useEffect(() => {
    if (!userId) {
      setCount(0)
      return
    }
    let ignore = false
    const load = async () => {
      const { count: unread, error } = await supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null)
        .neq('sender_id', userId)
      if (!ignore && !error) setCount(unread ?? 0)
    }
    load()

    const channel = supabase
      .channel(`unread-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, load)
      .subscribe()
    const timer = setInterval(load, 30000)
    window.addEventListener('focus', load)
    window.addEventListener('messages:read', load)

    return () => {
      ignore = true
      supabase.removeChannel(channel)
      clearInterval(timer)
      window.removeEventListener('focus', load)
      window.removeEventListener('messages:read', load)
    }
  }, [userId, location.pathname])

  return count
}
