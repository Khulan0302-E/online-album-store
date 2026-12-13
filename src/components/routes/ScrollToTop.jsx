import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Хуудас солигдох бүрт дээд хэсэг рүү буцаана.
// Үгүй бол доош гүйлгэсэн байрлал шинэ хуудсанд хэвээр үлддэг.
export default function ScrollToTop() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return null
}
