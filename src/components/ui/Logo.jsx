import { Link, useLocation } from 'react-router-dom'

export default function Logo({ className = '' }) {
  const location = useLocation()

  // Аль хэдийн нүүр хуудсан дээр байвал дээш нь гүйлгэнэ
  const handleClick = () => {
    if (location.pathname === '/') window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <Link to="/" onClick={handleClick} className={`flex items-center gap-2.5 ${className}`} aria-label="Хөвөө — нүүр хуудас">
      <img src="/khuvuu-mark.svg" alt="" className="h-9 w-9" />
      <span className="font-display text-xl font-bold tracking-wide">Хөвөө</span>
    </Link>
  )
}
