import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FiPlus, FiSearch, FiX } from 'react-icons/fi'
import { supabase } from '../lib/supabase'
import { getErrorMessage, GRADE_LABELS } from '../lib/format'
import useDebounce from '../hooks/useDebounce'
import ProductGrid, { ProductGridSkeleton } from '../components/product/ProductGrid'
import Pagination from '../components/ui/Pagination'
import { EmptyState, ErrorState } from '../components/ui/States'

const PAGE_SIZE = 12

const TABS = [
  { value: 'album', label: 'Хуучин пянз' },
  { value: 'merch', label: 'Хуучин мерч' },
]

const SORTS = {
  newest: { label: 'Шинээр нэмэгдсэн', column: 'created_at', ascending: false },
  price_asc: { label: 'Үнэ: багаас их', column: 'price', ascending: true },
  price_desc: { label: 'Үнэ: ихээс бага', column: 'price', ascending: false },
}

const SELECT =
  'id, title, price, cover_url, type, condition, grade, artist_name, seller_name, created_at, artist:artists(id, name), category:categories(id, name)'

export default function UsedShop() {
  const [params, setParams] = useSearchParams()
  const type = params.get('type') === 'merch' ? 'merch' : 'album'
  const q = params.get('q') ?? ''
  const grade = GRADE_LABELS[params.get('grade')] ? params.get('grade') : ''
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'newest'
  const page = Math.max(1, Number(params.get('page')) || 1)

  const [search, setSearch] = useState(q)
  const debouncedSearch = useDebounce(search)
  const [products, setProducts] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  const updateParams = useCallback(
    (changes) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          Object.entries(changes).forEach(([key, value]) => {
            if (value === '' || value == null) next.delete(key)
            else next.set(key, value)
          })
          if (!('page' in changes)) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )

  useEffect(() => {
    const value = debouncedSearch.trim()
    if (value !== q) updateParams({ q: value })
  }, [debouncedSearch])

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      let query = supabase
        .from('products')
        .select(SELECT, { count: 'exact' })
        .eq('is_active', true)
        .eq('condition', 'used')
        .eq('type', type)
      if (q) query = query.ilike('title', `%${q}%`)
      if (grade) query = query.eq('grade', grade)
      const { column, ascending } = SORTS[sort]
      const from = (page - 1) * PAGE_SIZE
      query = query.order(column, { ascending }).order('id').range(from, from + PAGE_SIZE - 1)

      const { data, count, error: apiError } = await query
      if (ignore) return
      setLoading(false)
      if (apiError) {
        setError(getErrorMessage(apiError))
        return
      }
      setProducts(data)
      setTotal(count ?? 0)
    }
    load()
    return () => {
      ignore = true
    }
  }, [type, q, grade, sort, page, reloadKey])

  const hasFilters = q || grade || sort !== 'newest'
  const clearFilters = () => {
    setSearch('')
    setParams({ type }, { replace: true })
  }

  return (
    <div className="container-page py-10">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-soft">Хэрэглэгчдийн зар</p>
          <h1 className="mt-2 text-3xl font-bold">Хуучин бараа</h1>
          <p className="mt-1 text-sm text-muted">Пянз цуглуулагчид болон фенүүдийн зарж буй хуучин пянз, мерч. Сонирхсон зарынхаа зарагчид шууд мессеж бичээрэй.</p>
        </div>
        <Link to="/sell" className="btn btn-primary self-start sm:self-auto">
          <FiPlus /> Зар оруулах
        </Link>
      </div>

      <nav className="mt-8 inline-flex rounded-full border border-line bg-surface p-1" aria-label="Хуучин барааны төрөл">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={type === tab.value}
            onClick={() => updateParams({ type: tab.value })}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
              type === tab.value ? 'bg-brand text-white' : 'text-muted hover:text-cream'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            className="input pl-10"
            placeholder={type === 'album' ? 'Хуучин пянз хайх…' : 'Хуучин мерч хайх…'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Хайх"
          />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Барааны байдал">
          <button type="button" onClick={() => updateParams({ grade: '' })} className={`chip ${grade === '' ? 'chip-active' : ''}`}>
            Бүх байдал
          </button>
          {Object.entries(GRADE_LABELS).map(([key, label]) => (
            <button key={key} type="button" onClick={() => updateParams({ grade: key })} className={`chip ${grade === key ? 'chip-active' : ''}`}>
              {label}
            </button>
          ))}
        </div>
        <select className="input md:w-52" value={sort} onChange={(e) => updateParams({ sort: e.target.value })} aria-label="Эрэмбэлэх">
          {Object.entries(SORTS).map(([key, s]) => (
            <option key={key} value={key}>{s.label}</option>
          ))}
        </select>
      </div>

      <div className="mt-3 flex min-h-6 items-center gap-4 text-sm text-muted">
        <span>{loading ? 'Хайж байна…' : `${total} зар`}</span>
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="flex items-center gap-1 text-soft hover:underline">
            <FiX /> Шүүлтүүр цэвэрлэх
          </button>
        )}
      </div>

      <section className="mt-6">
        {loading ? (
          <ProductGridSkeleton count={8} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : products.length === 0 ? (
          <EmptyState
            title={hasFilters ? 'Зар олдсонгүй' : 'Одоогоор зар алга'}
            message={hasFilters ? 'Хайлт, шүүлтүүрээ өөрчлөөд үзнэ үү.' : 'Хэрэглээгүй пянз, мерч байвал анхны зарыг та оруулаарай.'}
            action={
              hasFilters ? (
                <button type="button" className="btn btn-ghost" onClick={clearFilters}>Шүүлтүүр цэвэрлэх</button>
              ) : (
                <Link to="/sell" className="btn btn-primary"><FiPlus /> Зар оруулах</Link>
              )
            }
          />
        ) : (
          <>
            <ProductGrid products={products} />
            <Pagination
              page={page}
              totalPages={Math.ceil(total / PAGE_SIZE)}
              onChange={(p) => {
                updateParams({ page: p === 1 ? '' : String(p) })
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            />
          </>
        )}
      </section>
    </div>
  )
}
