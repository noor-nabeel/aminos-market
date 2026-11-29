import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, Menu, X, MessageCircle, Shield, Plus, Pencil, Trash2, Eye, EyeOff, LogOut, Package, LayoutDashboard } from 'lucide-react';
import { supabase, supabaseConfig, friendlyError } from './supabaseClient';
import './style.css';

const WA = (import.meta.env.VITE_WHATSAPP_NUMBER || '').replace(/\D/g, '');
const CATS = ['المنظفات', 'التموين', 'الشيبس والشوكولاتة'];
const BUCKET = 'product-images';
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const STAFF_ROLES = ['owner', 'manager', 'catalog_editor', 'viewer'];
const EDIT_ROLES = ['owner', 'manager', 'catalog_editor'];
const MANAGE_ROLES = ['owner', 'manager'];
const ROLE_LABELS = { owner: 'مدير رئيسي', manager: 'مدير', catalog_editor: 'محرر كتالوج', viewer: 'مشاهد' };
const DEFAULT_IMAGES = { logo_url: '/logo.jpg', storefront_url: '/storefront.jpg' };
const SITE_IMAGES = [{ key: 'logo_url', label: 'شعار الموقع (اللوغو)' }, { key: 'storefront_url', label: 'صورة الواجهة (الرئيسية ومن نحن)' }];
const PUBLIC_SETTING_KEYS = ['prices_visible', 'whatsapp_enabled', 'logo_url', 'storefront_url'];
const EMPTY_FORM ={ name: '', category: CATS[0], size: '', price: '', image_url: '', visible: true };
const demo = [{ id: 'd1', name: 'مسحوق غسيل', category: CATS[0], size: '2.5 كغم', image_url: '', visible: true, price: null }, { id: 'd2', name: 'سائل جلي', category: CATS[0], size: '1.5 لتر', image_url: '', visible: true, price: null }, { id: 'd3', name: 'أرز', category: CATS[1], size: '5 كغم', image_url: '', visible: true, price: null }, { id: 'd4', name: 'زيت نباتي', category: CATS[1], size: '1.5 لتر', image_url: '', visible: true, price: null }, { id: 'd5', name: 'شيبس', category: CATS[2], size: 'حجم عائلي', image_url: '', visible: true, price: null }, { id: 'd6', name: 'شوكولاتة', category: CATS[2], size: 'قطعة', image_url: '', visible: true, price: null }];

const randomId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
const NO_ROWS = 'لم يتم تنفيذ العملية: إما أن المنتج غير موجود أو أن حسابك لا يملك الصلاحية.';

function App() {
  const [products, setProducts] = useState([]), [category, setCategory] = useState('الكل'), [query, setQuery] = useState(''), [pricesVisible, setPricesVisible] = useState(false), [whatsappEnabled, setWhatsappEnabled] = useState(false), [whatsappNumber, setWhatsappNumber] = useState(WA), [publicWhatsapp, setPublicWhatsapp] = useState(''), [session, setSession] = useState(null), [role, setRole] = useState(null), [loading, setLoading] = useState(true), [showLogin, setShowLogin] = useState(false), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(supabaseConfig.message), [editing, setEditing] = useState(null), [form, setForm] = useState(EMPTY_FORM), [imageFile, setImageFile] = useState(null), [busy, setBusy] = useState(false), [mobileMenu, setMobileMenu] = useState(false), [tab, setTab] = useState('products'), [siteImages, setSiteImages] = useState(DEFAULT_IMAGES), [panelOpen, setPanelOpen] = useState(false);
  const fileInput = useRef(null);
  const admin = STAFF_ROLES.includes(role);
  const canEdit = EDIT_ROLES.includes(role);
  const canManage = MANAGE_ROLES.includes(role);

  const loadProducts = useCallback(async () => {
    if (!supabase) { setProducts(supabaseConfig.status === 'missing' ? demo : []); setLoading(false); return; }
    // RLS returns only visible products to visitors, and all products to active staff.
    const { data, error } = await supabase.from('products').select('*').order('created_at', { ascending: false });
    if (error) { setNotice('تعذر تحميل المنتجات: ' + friendlyError(error)); setProducts([]); }
    else { setNotice(''); setProducts(data || []); }
    setLoading(false);
  }, []);

  const loadSettings = useCallback(async (currentRole) => {
    if (!supabase) return;
    const { data, error } = await supabase.from('app_settings').select('key,value').in('key', PUBLIC_SETTING_KEYS);
    if (error) { setNotice('تعذر تحميل الإعدادات: ' + friendlyError(error)); return; }
    const settings = Object.fromEntries((data || []).map(r => [r.key, r.value]));
    setPricesVisible(settings.prices_visible === true);
    setWhatsappEnabled(settings.whatsapp_enabled === true);
    // Custom site images fall back to the bundled defaults when not set.
    setSiteImages(Object.fromEntries(Object.entries(DEFAULT_IMAGES).map(([k, def]) => [k, typeof settings[k] === 'string' && /^https:\/\//.test(settings[k]) ? settings[k] : def])));
    const { data: publicWA } = await supabase.rpc('get_public_whatsapp');
    setPublicWhatsapp(String(publicWA || '').replace(/\D/g, ''));
    // The private WhatsApp number is readable only by owner/manager (RLS); don't query it for anyone else.
    if (MANAGE_ROLES.includes(currentRole)) {
      const { data: privateWA } = await supabase.from('admin_private_settings').select('value').eq('key', 'whatsapp_number').maybeSingle();
      if (privateWA) setWhatsappNumber(String(privateWA.value || '').replace(/\D/g, ''));
    }
  }, []);

  const loadRole = useCallback(async (uid) => {
    const { data, error } = await supabase.from('admin_users').select('role,active').eq('user_id', uid).maybeSingle();
    if (error) { setError('تعذر التحقق من صلاحيات الحساب: ' + friendlyError(error)); setRole(null); return null; }
    const r = data?.active && STAFF_ROLES.includes(data.role) ? data.role : null;
    setRole(r);
    return r;
  }, []);

  // Load role, then reload products (staff also see hidden ones) and settings.
  const refreshForSession = useCallback(async (s) => {
    const r = s ? await loadRole(s.user.id) : null;
    if (!s) { setRole(null); setEditing(null); }
    await Promise.all([loadProducts(), loadSettings(r)]);
    return r;
  }, [loadRole, loadProducts, loadSettings]);

  useEffect(() => {
    if (!supabase) { loadProducts(); return; }
    // onAuthStateChange fires INITIAL_SESSION on subscribe, so no separate getSession() call is needed.
    // The callback must not await Supabase calls directly (that can deadlock the auth lock), so defer the work.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
      setTimeout(() => { refreshForSession(s); }, 0);
    });
    return () => subscription.unsubscribe();
  }, [loadProducts, refreshForSession]);

  const showHidden = admin;
  const filtered = useMemo(() => products.filter(p => (showHidden || p.visible !== false) && (category === 'الكل' || p.category === category) && (`${p.name} ${p.size || ''}`).toLowerCase().includes(query.trim().toLowerCase())), [products, category, query, showHidden]);

  async function login(e) {
    e.preventDefault(); setError('');
    if (!supabase) { setError(supabaseConfig.message || 'لوحة المدير تحتاج ربط قاعدة البيانات أولاً (VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY).'); return; }
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) { setError(friendlyError(error)); return; }
      const r = await refreshForSession(data.session);
      if (!r) {
        setError((prev) => prev || 'تم تسجيل الدخول، لكن هذا الحساب غير مضاف كمدير أو موظف فعّال في جدول admin_users.');
        await supabase.auth.signOut();
        return;
      }
      setPassword(''); setShowLogin(false); setTab('products'); setPanelOpen(true);
    } finally { setBusy(false); }
  }

  async function logout() { await supabase?.auth.signOut(); setSession(null); setRole(null); setEditing(null); setError(''); setPanelOpen(false); }

  function startAdd() { setError(''); setEditing('new'); setImageFile(null); setForm(EMPTY_FORM); setTab('products'); setPanelOpen(true); }
  function startEdit(p) { setError(''); setEditing(p.id); setImageFile(null); setForm({ name: p.name || '', category: CATS.includes(p.category) ? p.category : CATS[0], size: p.size || '', price: p.price ?? '', image_url: p.image_url || '', visible: p.visible !== false }); setTab('products'); setPanelOpen(true); }
  function cancelEdit() { setEditing(null); setImageFile(null); if (fileInput.current) fileInput.current.value = ''; }

  async function saveProduct(e) {
    e.preventDefault();
    if (!supabase) { setError('قاعدة البيانات غير متصلة.'); return; }
    if (!canEdit) { setError('حسابك لا يملك صلاحية تعديل المنتجات.'); return; }
    const name = form.name.trim();
    if (!name) { setError('اسم المنتج مطلوب.'); return; }
    const price = String(form.price).trim() === '' ? null : Number(form.price);
    if (price !== null && (!Number.isFinite(price) || price < 0)) { setError('السعر يجب أن يكون رقماً موجباً أو فارغاً.'); return; }
    if (imageFile) {
      if (!IMAGE_TYPES[imageFile.type]) { setError('صيغة الصورة يجب أن تكون JPG أو PNG أو WEBP.'); return; }
      if (imageFile.size > MAX_IMAGE_BYTES) { setError('حجم الصورة يجب ألا يتجاوز 5 ميغابايت.'); return; }
    }
    setBusy(true); setError('');
    let uploadedPath = null;
    try {
      let image_url = form.image_url.trim() || null;
      if (imageFile) {
        uploadedPath = `products/${randomId()}.${IMAGE_TYPES[imageFile.type]}`;
        const uploaded = await supabase.storage.from(BUCKET).upload(uploadedPath, imageFile, { contentType: imageFile.type, cacheControl: '31536000', upsert: false });
        if (uploaded.error) { uploadedPath = null; setError('تعذر رفع الصورة: ' + friendlyError(uploaded.error)); return; }
        image_url = supabase.storage.from(BUCKET).getPublicUrl(uploadedPath).data.publicUrl;
      }
      const payload = { name, category: form.category, size: form.size.trim() || null, price, image_url, visible: !!form.visible };
      const res = editing === 'new'
        ? await supabase.from('products').insert(payload).select('id')
        : await supabase.from('products').update(payload).eq('id', editing).select('id');
      if (res.error || !res.data?.length) {
        setError(res.error ? friendlyError(res.error) : NO_ROWS);
        // Don't leave an orphaned image behind if the product row was not saved.
        if (uploadedPath) await supabase.storage.from(BUCKET).remove([uploadedPath]);
        return;
      }
      cancelEdit();
      await loadProducts();
    } finally { setBusy(false); }
  }

  async function deleteProduct(p) {
    if (!canManage) { setError('حذف المنتجات متاح للمالك والمدير فقط.'); return; }
    if (!confirm(`حذف المنتج "${p.name}" نهائياً؟ لإخفائه فقط استخدم زر الإخفاء.`)) return;
    const { data, error } = await supabase.from('products').delete().eq('id', p.id).select('id');
    if (error || !data?.length) setError(error ? friendlyError(error) : NO_ROWS);
    else { setError(''); if (editing === p.id) cancelEdit(); loadProducts(); }
  }

  async function toggleProduct(p) {
    if (!canEdit) { setError('حسابك لا يملك صلاحية إخفاء أو إظهار المنتجات.'); return; }
    const { data, error } = await supabase.from('products').update({ visible: p.visible === false }).eq('id', p.id).select('id');
    if (error || !data?.length) setError(error ? friendlyError(error) : NO_ROWS);
    else { setError(''); loadProducts(); }
  }

  async function saveSetting(key, value, revert) {
    if (!supabase) { setError('اربط قاعدة البيانات أولاً لحفظ الإعدادات.'); return; }
    if (!canManage) { setError('تغيير الإعدادات متاح للمالك والمدير فقط.'); revert?.(); return; }
    if (key === 'whatsapp_number' && value && !/^\d{8,15}$/.test(value)) { setError('رقم واتساب يجب أن يكون بالصيغة الدولية بدون + (8 إلى 15 رقماً).'); return; }
    const table = key === 'whatsapp_number' ? 'admin_private_settings' : 'app_settings';
    const { error } = await supabase.from(table).upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) { setError(friendlyError(error)); revert?.(); }
    else setError('');
    await loadSettings(role);
  }

  async function uploadSiteImage(key, file, input) {
    if (!file) return;
    if (input) input.value = '';
    if (!supabase || !canManage) { setError('تغيير صور الموقع متاح للمالك والمدير فقط.'); return; }
    if (!IMAGE_TYPES[file.type]) { setError('صيغة الصورة يجب أن تكون JPG أو PNG أو WEBP.'); return; }
    if (file.size > MAX_IMAGE_BYTES) { setError('حجم الصورة يجب ألا يتجاوز 5 ميغابايت.'); return; }
    setBusy(true); setError('');
    try {
      const path = `site/${key.replace('_url', '')}-${randomId()}.${IMAGE_TYPES[file.type]}`;
      const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
      if (up.error) { setError('تعذر رفع الصورة: ' + friendlyError(up.error)); return; }
      await saveSetting(key, supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
    } finally { setBusy(false); }
  }

  async function resetSiteImage(key) {
    if (!supabase || !canManage) { setError('تغيير صور الموقع متاح للمالك والمدير فقط.'); return; }
    if (!confirm('إرجاع الصورة الأصلية للموقع؟')) return;
    const { error } = await supabase.from('app_settings').delete().eq('key', key);
    if (error) setError(friendlyError(error)); else setError('');
    await loadSettings(role);
  }

  const activeWA = whatsappEnabled ? publicWhatsapp : '';
  const waLink = (p) => { const msg = encodeURIComponent(`مرحباً أمينوس ماركت، أريد الاستفسار عن: ${p?.name || 'منتجاتكم'}${p?.size ? ' - ' + p.size : ''}`); return activeWA ? `https://wa.me/${activeWA}?text=${msg}` : '#'; };

  return <><header className="top"><div className="top-inner"><button className="icon-btn mobile-only" onClick={() => setMobileMenu(!mobileMenu)} aria-label="القائمة">{mobileMenu ? <X /> : <Menu />}</button><a className="brand" href="#home"><img src={siteImages.logo_url} alt="شعار أمينوس ماركت" /><span>AMINOS <b>MARKET</b></span></a><nav className={mobileMenu ? 'nav open' : 'nav'}><a href="#home">الرئيسية</a><a href="#catalog">المنتجات</a><a href="#about">من نحن</a><a href="#contact">تواصل معنا</a></nav><button className="admin-link" onClick={() => { if (admin) setPanelOpen(o => !o); else { setError(''); setShowLogin(true); } }}><Shield size={16} />{admin ? (panelOpen ? 'إغلاق اللوحة' : 'لوحة المدير') : 'دخول الإدارة'}</button></div></header>
    <main id="home"><section className="hero"><div className="hero-copy"><span className="eyebrow">AMINOS MARKET · أمينوس ماركت</span><h1>كل احتياجاتك،<br /><em>من مكان واحد.</em></h1><p>وجهتك للمواد التموينية والمنظفات والسناكس. تصفّح منتجاتنا وتواصل معنا بسهولة.</p><a className="gold-btn" href="#catalog">تصفّح المنتجات <span>←</span></a></div><div className="hero-photo"><img src={siteImages.storefront_url} alt="واجهة شركة أمينوس ماركت" /><div className="photo-tag">ثقة · جودة · تنوّع</div></div></section>
      <section className="categories"><div className="section-head"><div><span className="eyebrow">تسوّق حسب القسم</span><h2>أقسامنا الرئيسية</h2></div><span className="muted">3 أقسام رئيسية</span></div><div className="cat-grid">{CATS.map((c, i) => <button className={'cat-card cat-' + i} key={c} onClick={() => { setCategory(c); document.getElementById('catalog').scrollIntoView({ behavior: 'smooth' }); }}><span className="cat-no">0{i + 1}</span><strong>{c}</strong><span className="cat-arrow">↗</span></button>)}</div></section>
      <section className="catalog" id="catalog"><div className="section-head"><div><span className="eyebrow">كتالوج أمينوس</span><h2>اكتشف منتجاتنا</h2></div><div className="search"><Search size={18} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="ابحث عن منتج..." /></div></div><div className="filters"><button className={category === 'الكل' ? 'active' : ''} onClick={() => setCategory('الكل')}>الكل</button>{CATS.map(c => <button key={c} className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>{c}</button>)}</div>
        {notice && <p className="error notice" role="alert">{notice}</p>}
        {loading ? <p className="empty">جاري تحميل المنتجات...</p> : filtered.length ? <div className="product-grid">{filtered.map(p => <article className={p.visible === false ? 'product is-hidden' : 'product'} key={p.id}><div className="product-img">{p.image_url ? <img src={p.image_url} alt={p.name} loading="lazy" /> : <div className="img-placeholder"><Package size={34} /><span>صورة المنتج</span></div>}<span className="product-cat">{p.category}</span>{p.visible === false && <span className="hidden-tag"><EyeOff size={12} /> مخفي عن الزوار</span>}</div><div className="product-info"><h3>{p.name}</h3><p>{p.size || ' '}</p><div className="product-bottom">{pricesVisible && p.price != null ? <strong className="price">₪ {p.price}</strong> : <span className="price-hidden">السعر عند الاستفسار</span>}{whatsappEnabled && activeWA && <a className="wa-btn" href={waLink(p)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> استفسر</a>}</div></div>{canEdit && <div className="admin-tools"><button onClick={() => startEdit(p)}><Pencil size={15} /> تعديل</button><button onClick={() => toggleProduct(p)}>{p.visible === false ? <><Eye size={15} /> إظهار</> : <><EyeOff size={15} /> إخفاء</>}</button>{canManage && <button onClick={() => deleteProduct(p)}><Trash2 size={15} /> حذف</button>}</div>}</article>)}</div> : <div className="empty">لا توجد منتجات في هذا القسم حالياً. سنضيف المنتجات قريباً.</div>}</section>
      <section className="about" id="about"><img src={siteImages.storefront_url} alt="موقع أمينوس ماركت" /><div><span className="eyebrow">من نحن</span><h2>أمينوس ماركت</h2><p>نعمل على توفير مجموعة متنوعة من المواد التموينية والمنظفات ومنتجات السناكس، مع الحرص على سهولة الوصول للمنتجات والتواصل المباشر معنا.</p><a href="#contact" className="text-link">تواصل معنا ←</a></div></section>
      <section className="contact" id="contact"><span className="eyebrow">نحن هنا لمساعدتك</span><h2>تحتاج مساعدة أو استفسار؟</h2><p>تواصل مع فريق أمينوس ماركت مباشرة عبر واتساب.</p>{whatsappEnabled && activeWA ? <><a className="gold-btn" href={waLink(null)} target="_blank" rel="noreferrer"><MessageCircle size={18} /> تواصل عبر واتساب</a><small className="wa-number" dir="ltr">+{activeWA}</small></> : <span className="muted">يمكنكم التواصل معنا للاستفسار عن المنتجات.</span>}</section></main>
    <footer><span>© {new Date().getFullYear()} AMINOS MARKET</span><span>أمينوس ماركت · جميع الحقوق محفوظة</span></footer>
    {showLogin && <div className="modal-back" onClick={() => setShowLogin(false)}><form className="modal" onClick={e => e.stopPropagation()} onSubmit={login}><button type="button" className="close" onClick={() => setShowLogin(false)}><X /></button><Shield className="modal-icon" /><h2>دخول لوحة الإدارة</h2><p>للموظفين والمديرين المعتمدين فقط</p><label>البريد الإلكتروني<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label><label>كلمة المرور<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>{error && <div className="error" role="alert">{error}</div>}<button className="gold-btn full" disabled={busy}>{busy ? 'جاري التحقق...' : 'تسجيل الدخول'}</button></form></div>}
    {admin && panelOpen && <div className="admin-panel"><div className="admin-head"><div><span className="eyebrow">ADMIN CONTROL</span><h2>لوحة إدارة أمينوس</h2><small>{session?.user?.email} · {ROLE_LABELS[role]}</small></div><div className="admin-head-actions"><button className="logout" onClick={() => setPanelOpen(false)} aria-label="إغلاق لوحة المدير" title="إغلاق"><X size={16} /> إغلاق</button><button className="logout" onClick={logout}><LogOut size={16} /> خروج</button></div></div><div className="admin-tabs"><button className={tab === 'products' ? 'selected' : ''} onClick={() => setTab('products')}><Package /> المنتجات</button><button className={tab === 'settings' ? 'selected' : ''} onClick={() => setTab('settings')}><LayoutDashboard /> الإعدادات</button></div>
      {tab === 'products' && !editing && <div className="admin-content"><div className="admin-content-head"><h3>إدارة المنتجات ({products.length})</h3>{canEdit && <button className="gold-btn" onClick={startAdd}><Plus size={15} /> إضافة منتج</button>}</div>{!canEdit && <p className="muted">حسابك للمشاهدة فقط.</p>}{products.map(p => <div className="admin-row" key={p.id}><b>{p.name}{p.visible === false && <span className="muted"> · مخفي</span>}</b><span>{p.category}</span>{canEdit && <span className="admin-row-actions"><button onClick={() => startEdit(p)}>تعديل</button><button onClick={() => toggleProduct(p)}>{p.visible === false ? 'إظهار' : 'إخفاء'}</button>{canManage && <button onClick={() => deleteProduct(p)}>حذف</button>}</span>}</div>)}</div>}
      {tab === 'settings' && <div className="admin-content"><h3>إعدادات العرض والتواصل</h3><label className="switch-row">إظهار الأسعار للزوار <input type="checkbox" checked={pricesVisible} disabled={!canManage} onChange={e => { const v = e.target.checked; setPricesVisible(v); saveSetting('prices_visible', v, () => setPricesVisible(!v)); }} /></label><label className="switch-row">إظهار واتساب للزوار <input type="checkbox" checked={whatsappEnabled} disabled={!canManage} onChange={e => { const v = e.target.checked; setWhatsappEnabled(v); saveSetting('whatsapp_enabled', v, () => setWhatsappEnabled(!v)); }} /></label><label>رقم واتساب بصيغة دولية<input disabled={!canManage} dir="ltr" inputMode="numeric" value={whatsappNumber} onChange={e => setWhatsappNumber(e.target.value.replace(/\D/g, ''))} placeholder="9705xxxxxxxx" /></label><button className="gold-btn" disabled={!canManage} onClick={() => saveSetting('whatsapp_number', whatsappNumber)}>حفظ رقم واتساب</button>
        <h3 className="site-images-title">صور الموقع</h3>{SITE_IMAGES.map(({ key, label }) => <div className="site-image-row" key={key}><img className="edit-preview" src={siteImages[key]} alt={label} /><div className="site-image-controls"><b>{label}</b><label className="site-image-upload">رفع صورة جديدة (JPG / PNG / WEBP، حتى 5MB)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={!canManage || busy} onChange={e => uploadSiteImage(key, e.target.files?.[0], e.target)} /></label>{siteImages[key] !== DEFAULT_IMAGES[key] && <button type="button" disabled={!canManage || busy} onClick={() => resetSiteImage(key)}>إرجاع الصورة الأصلية</button>}</div></div>)}{busy && <p className="muted">جاري رفع الصورة...</p>}</div>}
      {editing && <form className="edit-form" onSubmit={saveProduct}><h3>{editing === 'new' ? 'إضافة منتج' : 'تعديل منتج'}</h3><input required placeholder="اسم المنتج" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /><select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>{CATS.map(c => <option key={c}>{c}</option>)}</select><input placeholder="الحجم / الوزن" value={form.size} onChange={e => setForm({ ...form, size: e.target.value })} /><input type="number" min="0" step="0.01" placeholder="السعر (اختياري)" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} /><label>رفع صورة المنتج (JPG / PNG / WEBP، حتى 5MB)<input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setImageFile(e.target.files?.[0] || null)} /></label>{!imageFile && form.image_url && <img className="edit-preview" src={form.image_url} alt="الصورة الحالية" />}<input placeholder="أو رابط صورة مباشر" dir="ltr" value={form.image_url} onChange={e => setForm({ ...form, image_url: e.target.value })} /><label><input type="checkbox" checked={form.visible} onChange={e => setForm({ ...form, visible: e.target.checked })} /> ظاهر للزوار</label><button className="gold-btn" disabled={busy}>{busy ? 'جاري الحفظ...' : 'حفظ المنتج'}</button><button type="button" onClick={cancelEdit} disabled={busy}>إلغاء</button></form>}
      {error && <p className="error" role="alert">{error}</p>}</div>}
  </>;
}
createRoot(document.getElementById('root')).render(<App />);
