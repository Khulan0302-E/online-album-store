import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FiSearch, FiX } from 'react-icons/fi'
import { supabase } from '../lib/supabase'
import { getErrorMessage } from '../lib/format'
import useDebounce from '../hooks/useDebounce'
import ProductGrid, { ProductGridSkeleton } from '../components/product/ProductGrid'
import Pagination from '../components/ui/Pagination'
import RecordsView from './RecordsView'
import { EmptyState, ErrorState } from '../components/ui/States'

const PAGE_SIZE = 12

const SORTS = {
  newest: { label: 'Шинээр нэмэгдсэн', column: 'created_at', ascending: false },
  price_asc: { label: 'Үнэ: багаас их', column: 'price', ascending: true },
  price_desc: { label: 'Үнэ: ихээс бага', column: 'price', ascending: false },
  title: { label: 'Нэрээр (А–Я)', column: 'title', ascending: true },
}

const PRODUCT_SELECT = 'id, title, price, cover_url, type, condition, grade, artist_name, release_date, created_at, artist:artists(id, name), category:categories(id, name)'

export default function Shop() {
  const [params] = useSearchParams()
  return params.get('type') === 'album' ? <RecordsView /> : <ShopGrid />
}

function ShopGrid() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const type = params.get('type') ?? ''
  const category = params.get('category') ?? ''
  const min = params.get('min') ?? ''
  const max = params.get('max') ?? ''
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'newest'
  const page = Math.max(1, Number(params.get('page')) || 1)

  const [search, setSearch] = useState(q)
  const debouncedSearch = useDebounce(search)
  const [priceInput, setPriceInput] = useState({ min, max })

  const [categories, setCategories] = useState([])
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
    supabase
      .from('categories')
      .select('id, name, type')
      .order('name')
      .then(({ data }) => setCategories(data ?? []))
  }, [])

  useEffect(() => {
    const value = debouncedSearch.trim()
    if (value !== q) updateParams({ q: value })
  }, [debouncedSearch])

  useEffect(() => {
    let ignore = false

    async function load() {
      setLoading(true)
      setError(null)

      let query = supabase.from('products').select(PRODUCT_SELECT, { count: 'exact' }).eq('is_active', true).eq('condition', 'new')

      if (q) query = query.ilike('title', `%${q}%`)
      if (type) query = query.eq('type', type)
      if (category) query = query.eq('category_id', category)
      if (min) query = query.gte('price', min)
      if (max) query = query.lte('price', max)

      const { column, ascending } = SORTS[sort]
      const from = (page - 1) * PAGE_SIZE
      query = query
        .order(column, { ascending, nullsFirst: false })
        .order('id')
        .range(from, from + PAGE_SIZE - 1)

      const { data, count, error: apiError } = await query
      if (ignore) return

      if (apiError) {
        if (page > 1) {
          updateParams({ page: '' })
          return
        }
        setError(getErrorMessage(apiError))
        setLoading(false)
        return
      }

      setProducts(data)
      setTotal(count ?? 0)
      setLoading(false)
    }

    load()
    return () => {
      ignore = true
    }
  }, [q, type, category, min, max, sort, page, reloadKey, updateParams])

  const applyPrice = (e) => {
    e.preventDefault()
    updateParams({ min: priceInput.min, max: priceInput.max })
  }

  const clearFilters = () => {
    setSearch('')
    setPriceInput({ min: '', max: '' })
    setParams(type ? { type } : {}, { replace: true })
  }

  const hasFilters = q || category || min || max || sort !== 'newest'
  const totalPages = Math.ceil(total / PAGE_SIZE)

  return (
    <div className="container-page py-10">
      <div>
        <h1 className="text-3xl font-bold">{type === 'merch' ? 'Мерч' : 'Дэлгүүр'}</h1>
        <p className="mt-1 text-sm text-muted">Шинэ пянз, уран бүтээлчдийн албан ёсны мерч</p>
      </div>

      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            className="input pl-10"
            placeholder="Пянз, мерч хайх…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Хайх"
          />
        </div>
        <select className="input lg:w-48" value={category} onChange={(e) => updateParams({ category: e.target.value })} aria-label="Ангилал">
          <option value="">Бүх ангилал</option>
          {categories
            .filter((c) => !type || c.type === type)
            .map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
        </select>
        <form onSubmit={applyPrice} className="flex items-center gap-2" aria-label="Үнээр шүүх">
          <input
            type="number"
            min="0"
            className="input lg:w-28"
            placeholder="Доод ₮"
            value={priceInput.min}
            onChange={(e) => setPriceInput({ ...priceInput, min: e.target.value })}
            aria-label="Доод үнэ"
          />
          <span className="text-muted">–</span>
          <input
            type="number"
            min="0"
            className="input lg:w-28"
            placeholder="Дээд ₮"
            value={priceInput.max}
            onChange={(e) => setPriceInput({ ...priceInput, max: e.target.value })}
            aria-label="Дээд үнэ"
          />
          <button type="submit" className="btn btn-ghost shrink-0">Шүүх</button>
        </form>
        <select className="input lg:w-52" value={sort} onChange={(e) => updateParams({ sort: e.target.value })} aria-label="Эрэмбэлэх">
          {Object.entries(SORTS).map(([key, s]) => (
            <option key={key} value={key}>{s.label}</option>
          ))}
        </select>
      </div>

      <div className="mt-3 flex min-h-6 items-center gap-4 text-sm text-muted">
        <span>{loading ? 'Хайж байна…' : `${total} бүтээгдэхүүн`}</span>
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="flex items-center gap-1 text-soft hover:underline">
            <FiX /> Шүүлтүүр цэвэрлэх
          </button>
        )}
      </div>

      <section className="mt-6">
        {loading ? (
          <ProductGridSkeleton count={PAGE_SIZE} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : products.length === 0 ? (
          <EmptyState
            icon={FiSearch}
            title="Илэрц олдсонгүй"
            message="Хайлтын үг эсвэл шүүлтүүрээ өөрчлөөд дахин оролдоно уу."
            action={
              hasFilters && (
                <button type="button" className="btn btn-ghost" onClick={clearFilters}>
                  Шүүлтүүр цэвэрлэх
                </button>
              )
            }
          />
        ) : (
          <>
            <ProductGrid products={products} />
            <Pagination page={page} totalPages={totalPages} onChange={(p) => {
              updateParams({ page: p === 1 ? '' : String(p) })
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }} />
          </>
        )}
      </section>
    </div>
  )
}
