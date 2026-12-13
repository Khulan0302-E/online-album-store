import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { FiArrowLeft } from 'react-icons/fi'
import { supabase } from '../lib/supabase'
import { getErrorMessage, GRADE_LABELS } from '../lib/format'
import { uploadFile } from '../lib/storage'
import { useAuth } from '../context/AuthContext'
import ImageUpload from '../components/admin/ImageUpload'
import Field from '../components/ui/Field'
import Spinner, { PageSpinner } from '../components/ui/Spinner'
import { EmptyState, ErrorState } from '../components/ui/States'

const EMPTY = {
  type: 'album',
  title: '',
  artist: '',
  category_id: '',
  grade: 'good',
  price: '',
  stock: '1',
  size: '',
  color: '',
  description: '',
  cover_url: '',
}

const GRADE_HINTS = {
  like_new: 'Бараг хэрэглээгүй, зураасгүй',
  good: 'Хэрэглэсэн ч сайн тоглодог, бага зэргийн ул мөртэй',
  fair: 'Илт элэгдэлтэй, гэхдээ ажилладаг',
}

export default function SellForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const { user, isAdmin } = useAuth()
  const navigate = useNavigate()

  const [form, setForm] = useState(EMPTY)
  const [variantId, setVariantId] = useState(null)
  const [coverFile, setCoverFile] = useState(null)
  const [artists, setArtists] = useState([])
  const [categories, setCategories] = useState([])
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [notAllowed, setNotAllowed] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    setLoadError(null)
    const [artistsRes, categoriesRes] = await Promise.all([
      supabase.from('artists').select('id, name').order('name'),
      supabase.from('categories').select('id, name, type').order('name'),
    ])
    const lookupError = artistsRes.error ?? categoriesRes.error
    if (lookupError) {
      setLoadError(getErrorMessage(lookupError))
      setLoading(false)
      return
    }
    setArtists(artistsRes.data)
    setCategories(categoriesRes.data)

    if (isEdit) {
      const { data, error } = await supabase
        .from('products')
        .select('*, artist:artists(name), product_variants(id, size, color, stock, created_at)')
        .eq('id', id)
        .maybeSingle()
      if (error) {
        setLoadError(getErrorMessage(error))
        setLoading(false)
        return
      }
      if (!data || data.condition !== 'used' || (data.seller_id !== user.id && !isAdmin)) {
        setNotAllowed(true)
        setLoading(false)
        return
      }
      const variant = [...data.product_variants].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]
      setVariantId(variant?.id ?? null)
      setForm({
        type: data.type,
        title: data.title,
        artist: data.artist?.name ?? data.artist_name ?? '',
        category_id: data.category_id ? String(data.category_id) : '',
        grade: data.grade ?? 'good',
        price: String(Number(data.price)),
        stock: String(variant?.stock ?? 1),
        size: variant?.size ?? '',
        color: variant?.color ?? '',
        description: data.description ?? '',
        cover_url: data.cover_url ?? '',
      })
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [id])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const isAlbum = form.type === 'album'
  const albumCategory = categories.find((c) => c.type === 'album')
  const merchCategories = categories.filter((c) => c.type === 'merch')

  const validate = () => {
    const next = {}
    if (form.title.trim().length < 2) next.title = 'Нэр оруулна уу'
    if (form.artist.trim().length < 2) next.artist = 'Уран бүтээлчийн нэрийг оруулна уу'
    if (!isAlbum && !form.category_id) next.category_id = 'Ангилал сонгоно уу'
    if (isAlbum && !albumCategory) next.title = 'Пянзны ангилал олдсонгүй. Админд хандана уу'
    const price = Number(form.price)
    if (!form.price || !Number.isFinite(price) || price < 100) next.price = 'Үнэ 100₮-өөс их байна'
    const stock = Number(form.stock)
    if (!Number.isInteger(stock) || stock < 0 || stock > 10) next.stock = 'Тоо ширхэг 0–10 хооронд бүхэл тоо байна'
    if (form.description.trim().length < 10) next.description = 'Барааны байдлыг 10-аас доошгүй тэмдэгтээр тайлбарлана уу'
    if (!form.cover_url && !coverFile) next.cover = 'Барааны зургийг оруулна уу'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) {
      toast.error('Формын алдааг засна уу')
      return
    }

    setSaving(true)
    let productId = id
    try {
      let coverUrl = form.cover_url || null
      if (coverFile) coverUrl = await uploadFile('images', `used/${user.id}`, coverFile)

      // Манай жагсаалтад байгаа уран бүтээлч бол холбоно, үгүй бол нэрийг нь текстээр хадгална
      const artistText = form.artist.trim()
      const matched = artists.find((a) => a.name.toLowerCase() === artistText.toLowerCase())

      const payload = {
        type: form.type,
        title: form.title.trim(),
        artist_id: matched?.id ?? null,
        artist_name: matched ? null : artistText,
        category_id: isAlbum ? albumCategory.id : Number(form.category_id),
        price: Number(form.price),
        grade: form.grade,
        description: form.description.trim(),
        cover_url: coverUrl,
        condition: 'used',
      }

      if (isEdit) {
        const { error } = await supabase.from('products').update(payload).eq('id', id)
        if (error) throw error
      } else {
        const { data, error } = await supabase
          .from('products')
          .insert({ ...payload, seller_id: user.id, is_active: true })
          .select('id')
          .single()
        if (error) throw error
        productId = data.id
      }

      const variant = {
        product_id: productId,
        format: isAlbum ? 'vinyl' : null,
        size: isAlbum ? null : form.size.trim() || null,
        color: isAlbum ? null : form.color.trim() || null,
        stock: Number(form.stock),
      }
      const { error: variantError } = variantId
        ? await supabase.from('product_variants').update(variant).eq('id', variantId)
        : await supabase.from('product_variants').insert(variant)
      if (variantError) throw variantError

      toast.success(isEdit ? 'Зар шинэчлэгдлээ' : 'Зар нийтлэгдлээ')
      navigate(`/products/${productId}`)
    } catch (err) {
      toast.error(getErrorMessage(err))
      if (!isEdit && productId) navigate(`/sell/${productId}`, { replace: true })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <PageSpinner />
  if (loadError) {
    return (
      <div className="container-page py-12">
        <ErrorState message={loadError} onRetry={load} />
      </div>
    )
  }
  if (notAllowed) {
    return (
      <div className="container-page py-12">
        <EmptyState title="Зар олдсонгүй" message="Энэ зар байхгүй эсвэл таных биш байна." action={<Link to="/my-listings" className="btn btn-primary">Миний зарууд</Link>} />
      </div>
    )
  }

  return (
    <div className="container-page max-w-3xl py-10">
      <Link to="/my-listings" className="mb-6 inline-flex items-center gap-2 text-sm text-muted hover:text-cream">
        <FiArrowLeft /> Миний зарууд
      </Link>
      <h1 className="text-3xl font-bold">{isEdit ? 'Зар засах' : 'Хуучин бараа зарах'}</h1>
      <p className="mt-1 text-sm text-muted">Зар тань «Хуучин бараа» хэсэгт шууд нийтлэгдэнэ. Сонирхсон хэрэглэгчид танд мессеж бичиж, та нартаа тохиролцоно.</p>

      <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
        <section className="card space-y-5 p-6">
          <div>
            <span className="mb-1.5 block text-sm font-medium">Юу зарах вэ?</span>
            <div className="flex gap-2">
              {[
                { value: 'album', label: 'Хуучин пянз' },
                { value: 'merch', label: 'Хуучин мерч' },
              ].map((t) => (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={form.type === t.value}
                  onClick={() => setForm((f) => ({ ...f, type: t.value, category_id: '' }))}
                  className={`chip ${form.type === t.value ? 'chip-active' : ''}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={isAlbum ? 'Пянзны нэр' : 'Барааны нэр'} error={errors.title} className="sm:col-span-2">
              <input className="input" value={form.title} onChange={set('title')} placeholder={isAlbum ? 'Жишээ: Хурд — Сэтгэлийн шарх' : 'Жишээ: 2019 оны тоглолтын подволк'} />
            </Field>
            <Field label="Уран бүтээлч" error={errors.artist} hint="Жагсаалтад байхгүй бол нэрийг нь бичнэ үү">
              <input className="input" list="artist-options" value={form.artist} onChange={set('artist')} />
              <datalist id="artist-options">
                {artists.map((a) => (
                  <option key={a.id} value={a.name} />
                ))}
              </datalist>
            </Field>
            {!isAlbum && (
              <Field label="Ангилал" error={errors.category_id}>
                <select className="input" value={form.category_id} onChange={set('category_id')}>
                  <option value="">Сонгох…</option>
                  {merchCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
            )}
            {!isAlbum && (
              <>
                <Field label="Хэмжээ">
                  <input className="input" placeholder="M" value={form.size} onChange={set('size')} />
                </Field>
                <Field label="Өнгө">
                  <input className="input" placeholder="Хар" value={form.color} onChange={set('color')} />
                </Field>
              </>
            )}
            <Field label="Үнэ (₮)" error={errors.price}>
              <input type="number" min="100" className="input" value={form.price} onChange={set('price')} />
            </Field>
            <Field label="Тоо ширхэг" error={errors.stock} hint="Зарагдсаны дараа 0 болгоно">
              <input type="number" min="0" max="10" step="1" className="input" value={form.stock} onChange={set('stock')} />
            </Field>
          </div>
        </section>

        <section className="card space-y-4 p-6">
          <span className="block text-sm font-medium">Барааны байдал</span>
          <div className="grid gap-3 sm:grid-cols-3">
            {Object.entries(GRADE_LABELS).map(([key, label]) => (
              <label
                key={key}
                className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-4 transition ${
                  form.grade === key ? 'border-brand bg-brand/5' : 'border-line hover:border-soft'
                }`}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input type="radio" name="grade" value={key} checked={form.grade === key} onChange={set('grade')} className="accent-[#1f4e8c]" />
                  {label}
                </span>
                <span className="text-xs text-muted">{GRADE_HINTS[key]}</span>
              </label>
            ))}
          </div>
          <Field label="Тайлбар" error={errors.description} hint="Зураас, гэмтэл, хавтасны байдал, хэзээ авсан гэх мэт">
            <textarea rows={4} className="input" value={form.description} onChange={set('description')} />
          </Field>
        </section>

        <section className="card p-6">
          <ImageUpload
            label="Барааны зураг"
            currentUrl={form.cover_url}
            onFileChange={setCoverFile}
            onClear={() => setForm((f) => ({ ...f, cover_url: '' }))}
          />
          {errors.cover && <p className="mt-2 text-xs text-red-600">{errors.cover}</p>}
        </section>

        <div className="flex justify-end gap-3">
          <Link to="/my-listings" className="btn btn-ghost">Болих</Link>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <Spinner className="h-4 w-4" />}
            {isEdit ? 'Хадгалах' : 'Зар нийтлэх'}
          </button>
        </div>
      </form>
    </div>
  )
}
