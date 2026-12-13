import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { FiCheckCircle, FiEdit2, FiMessageCircle, FiPlus, FiRotateCcw, FiTag, FiTrash2 } from 'react-icons/fi'
import { supabase } from '../lib/supabase'
import { artistName, formatDate, formatPrice, getErrorMessage, GRADE_LABELS } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import CoverImage from '../components/ui/CoverImage'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import { PageSpinner } from '../components/ui/Spinner'
import { EmptyState, ErrorState } from '../components/ui/States'

function stockOf(product) {
  return product.product_variants.reduce((sum, v) => sum + (v.stock ?? 0), 0)
}

function listingStatus(product) {
  const stock = stockOf(product)
  if (!product.is_active) return { label: 'Нуугдсан', className: 'bg-line text-muted' }
  if (stock === 0) return { label: 'Зарагдсан', className: 'bg-emerald-100 text-emerald-800' }
  return { label: `Идэвхтэй · ${stock} ширхэг`, className: 'bg-brand/10 text-brand' }
}

export default function MyListings() {
  const { user } = useAuth()
  const [listings, setListings] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setLoading(true)
    setError(null)
    const { data, error: apiError } = await supabase
      .from('products')
      .select('id, title, type, price, grade, cover_url, is_active, artist_name, created_at, artist:artists(name), product_variants(stock)')
      .eq('seller_id', user.id)
      .order('created_at', { ascending: false })
    setLoading(false)
    if (apiError) setError(getErrorMessage(apiError))
    else setListings(data)
  }

  useEffect(() => {
    load()
  }, [user.id])

  const setSold = async (product, sold) => {
    const { error: apiError } = await supabase
      .from('product_variants')
      .update({ stock: sold ? 0 : 1 })
      .eq('product_id', product.id)
    if (apiError) {
      toast.error(getErrorMessage(apiError))
      return
    }
    toast.success(sold ? '«Зарагдсан» гэж тэмдэглэлээ' : 'Зар дахин идэвхжлээ')
    load()
  }

  const confirmDelete = async () => {
    setBusy(true)
    const { error: apiError } = await supabase.from('products').delete().eq('id', deleting.id)
    setBusy(false)
    if (apiError) {
      toast.error(
        apiError.code === '23503'
          ? 'Захиалгад орсон зарыг устгах боломжгүй. Тоо ширхэгийг 0 болгоно уу.'
          : getErrorMessage(apiError),
      )
      return
    }
    toast.success('Зар устгагдлаа')
    setDeleting(null)
    load()
  }

  return (
    <div className="container-page py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Миний зарууд</h1>
          <p className="mt-1 text-sm text-muted">Таны зарж буй хуучин пянз, мерч</p>
        </div>
        <div className="flex gap-2 self-start">
          <Link to="/messages" className="btn btn-ghost">
            <FiMessageCircle /> Мессеж
          </Link>
          <Link to="/sell" className="btn btn-primary">
            <FiPlus /> Шинэ зар
          </Link>
        </div>
      </div>

      {loading ? (
        <PageSpinner />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : listings.length === 0 ? (
        <EmptyState
          icon={FiTag}
          title="Зар алга"
          message="Сонсохоо больсон пянз, өмсөхөө больсон мерчээ зараарай."
          action={<Link to="/sell" className="btn btn-primary"><FiPlus /> Анхны зараа оруулах</Link>}
        />
      ) : (
        <div className="card divide-y divide-line">
          {listings.map((product) => {
            const status = listingStatus(product)
            return (
              <div key={product.id} className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
                <Link to={`/products/${product.id}`} className="shrink-0">
                  <CoverImage src={product.cover_url} alt={product.title} className="h-20 w-20 rounded-xl" />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link to={`/products/${product.id}`} className="line-clamp-1 font-semibold hover:text-soft">{product.title}</Link>
                  <p className="text-sm text-muted">
                    {artistName(product)} · {product.type === 'album' ? 'Пянз' : 'Мерч'}
                    {product.grade ? ` · ${GRADE_LABELS[product.grade]}` : ''}
                  </p>
                  <p className="text-xs text-muted">Нийтэлсэн: {formatDate(product.created_at)}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
                <p className="w-28 text-right font-semibold">{formatPrice(product.price)}</p>
                <div className="flex gap-1">
                  {product.is_active && stockOf(product) > 0 && (
                    <button type="button" onClick={() => setSold(product, true)} className="p-2 text-muted hover:text-emerald-700" aria-label="Зарагдсан болгох" title="Зарагдсан болгох">
                      <FiCheckCircle />
                    </button>
                  )}
                  {product.is_active && stockOf(product) === 0 && (
                    <button type="button" onClick={() => setSold(product, false)} className="p-2 text-muted hover:text-brand" aria-label="Дахин идэвхжүүлэх" title="Дахин идэвхжүүлэх">
                      <FiRotateCcw />
                    </button>
                  )}
                  <Link to={`/sell/${product.id}`} className="p-2 text-muted hover:text-cream" aria-label="Засах">
                    <FiEdit2 />
                  </Link>
                  <button type="button" onClick={() => setDeleting(product)} className="p-2 text-muted hover:text-red-600" aria-label="Устгах">
                    <FiTrash2 />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Зар устгах уу?"
        message={deleting ? `"${deleting.title}" зар устгагдана. Энэ үйлдлийг буцаах боломжгүй.` : ''}
        loading={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}
