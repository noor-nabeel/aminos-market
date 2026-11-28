import { createClient } from '@supabase/supabase-js';

// Browser-side Supabase client.
// Only a Publishable key (sb_publishable_...) or the legacy anon JWT may be used here.
// Secret keys (sb_secret_...) and service_role JWTs are refused and never sent from the browser.

const clean = (value) => String(value ?? '').trim().replace(/^['"]+|['"]+$/g, '').trim();

function normalizeUrl(raw) {
  // Accept values pasted with a trailing slash or an API path, e.g. https://xyz.supabase.co/rest/v1/
  return clean(raw).replace(/\/+$/, '').replace(/\/(rest|auth|storage)\/v1(\/.*)?$/i, '');
}

function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
  } catch {
    return null;
  }
}

const projectRefFromUrl = (url) => /^https:\/\/([a-z0-9]{20})\.supabase\.co$/i.exec(url)?.[1] ?? null;

export const supabaseUrl = normalizeUrl(import.meta.env.VITE_SUPABASE_URL);
const supabaseKey = clean(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY);

const KEY_HELP = 'انسخ مفتاح Publishable (يبدأ بـ sb_publishable_) من مشروع أمينوس في Supabase > Project Settings > API Keys، وضعه في متغير VITE_SUPABASE_ANON_KEY على Vercel، ثم أعد النشر (Redeploy).';

function checkConfig() {
  if (!supabaseUrl && !supabaseKey) return { status: 'missing', message: '' };
  if (!supabaseUrl) return { status: 'invalid', message: 'متغير VITE_SUPABASE_URL غير موجود.' };
  if (!supabaseKey) return { status: 'invalid', message: 'مفتاح Supabase غير موجود. ' + KEY_HELP };
  if (!/^https?:\/\/[^\s]+$/i.test(supabaseUrl)) return { status: 'invalid', message: 'رابط VITE_SUPABASE_URL غير صالح؛ يجب أن يكون مثل https://PROJECT_REF.supabase.co' };

  if (supabaseKey.startsWith('sb_secret_')) {
    return { status: 'blocked', message: 'تم إيقاف الاتصال: الموقع يحتوي على مفتاح Secret وهذا ممنوع في المتصفح. احذف هذا المفتاح من متغيرات Vercel وقم بتدويره (Rotate) في Supabase، ثم ' + KEY_HELP };
  }
  if (supabaseKey.startsWith('eyJ')) {
    const payload = decodeJwtPayload(supabaseKey);
    if (!payload) return { status: 'invalid', message: 'مفتاح Supabase تالف أو منسوخ بشكل ناقص. ' + KEY_HELP };
    if (payload.role === 'service_role') {
      return { status: 'blocked', message: 'تم إيقاف الاتصال: الموقع يحتوي على مفتاح service_role وهذا ممنوع في المتصفح. ' + KEY_HELP };
    }
    const ref = projectRefFromUrl(supabaseUrl);
    if (payload.ref && ref && payload.ref !== ref) {
      return { status: 'invalid', message: 'مفتاح Supabase يخص مشروعاً آخر غير مشروع الرابط VITE_SUPABASE_URL. ' + KEY_HELP };
    }
  } else if (!supabaseKey.startsWith('sb_publishable_')) {
    return { status: 'invalid', message: 'صيغة مفتاح Supabase غير معروفة. ' + KEY_HELP };
  }
  return { status: 'ok', message: '' };
}

export const supabaseConfig = checkConfig();

export const supabase = supabaseConfig.status === 'ok'
  ? createClient(supabaseUrl, supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  : null;

// Translate Supabase/PostgREST/Storage errors into actionable Arabic messages.
export function friendlyError(err) {
  const msg = String(err?.message || err?.error_description || err || '');
  const code = String(err?.code || '');
  if (/invalid api key|no api key found/i.test(msg)) return 'مفتاح Supabase المستخدم في الموقع مرفوض (Invalid API key)، غالباً لأنه يخص مشروع Supabase آخر أو نُسخ بشكل خاطئ. ' + KEY_HELP;
  if (/secret api key/i.test(msg)) return 'تم رفض مفتاح Secret داخل المتصفح. ' + KEY_HELP;
  if (/invalid login credentials/i.test(msg)) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (/email not confirmed/i.test(msg)) return 'البريد الإلكتروني غير مؤكد. أكّد المستخدم من Supabase > Authentication > Users.';
  if (/rate limit|too many/i.test(msg)) return 'محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.';
  if (/bucket not found/i.test(msg)) return 'مخزن الصور product-images غير موجود. شغّل ملف supabase-schema.sql في Supabase.';
  if (/mime type|invalid_mime/i.test(msg)) return 'صيغة الصورة غير مسموحة. استخدم JPG أو PNG أو WEBP.';
  if (/exceeded the maximum allowed size|payload too large/i.test(msg)) return 'حجم الصورة أكبر من 5 ميغابايت.';
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) return 'لا تملك صلاحية تنفيذ هذه العملية. تحقق من دور حسابك في جدول admin_users ومن تشغيل ملف supabase-schema.sql.';
  if (code === 'PGRST202' || /could not find the function/i.test(msg)) return 'دالة مطلوبة غير موجودة في قاعدة البيانات. شغّل ملف supabase-schema.sql.';
  if (code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(msg)) return 'جداول قاعدة البيانات غير موجودة. شغّل ملف supabase-schema.sql.';
  if (code === '23514' || /check constraint/i.test(msg)) return 'قيمة غير مسموحة (تحقق من القسم أو السعر).';
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return 'تعذر الاتصال بخادم Supabase. تحقق من الإنترنت ومن رابط VITE_SUPABASE_URL.';
  return msg || 'حدث خطأ غير متوقع.';
}
