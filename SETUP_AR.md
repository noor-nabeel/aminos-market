# دليل تشغيل أمينوس ماركت

## ما أصبح جاهزاً في المستودع
- واجهة عربية متجاوبة بهوية سوداء وذهبية.
- أقسام: المنظفات، التموين، الشيبس والشوكولاتة.
- بطاقات منتجات مع بحث وتصنيف.
- لوحة إدارة للمنتجات والإعدادات.
- الأسعار مخفية افتراضياً، ويمكن للمالك/المدير إظهارها أو إخفاؤها.
- إظهار واتساب اختياري من لوحة الإدارة.
- رفع صور المنتجات إلى Supabase Storage (JPG/PNG/WEBP حتى 5MB).

## 1) إعداد قاعدة بيانات Supabase
1. افتح مشروع Supabase الخاص بأمينوس ماركت فقط.
2. افتح SQL Editor ثم New query.
3. افتح ملف `supabase-schema.sql` في هذا المستودع، وانسخ محتواه كاملاً إلى SQL Editor.
4. اضغط Run وانتظر نجاح التنفيذ. هذا ينشئ الجداول وسياسات RLS ومخزن صور المنتجات، ويفصل رقم واتساب في جدول خاص لا يقرأه إلا المالك والمدير. عند إيقاف واتساب لا يعيد الموقع الرقم للزوار.
5. لا تشغّل هذا الملف في مشروع AYSEL؛ المشروعان منفصلان.

## 2) إنشاء حساب المدير الرئيسي
1. في Supabase افتح Authentication ثم Users ثم Add user.
2. أنشئ حساباً ببريد المدير وكلمة مرور قوية، وأكّد البريد إن كان إعداد المشروع يتطلب ذلك.
3. انسخ UUID الخاص بالمستخدم من قائمة Users.
4. في SQL Editor نفّذ الاستعلام التالي بعد استبدال النص بالـ UUID الحقيقي:

```sql
insert into public.admin_users(user_id, role, active)
values ('ضع-UUID-المستخدم-هنا', 'owner', true)
on conflict (user_id) do update set role='owner', active=true;
```

5. افتح الموقع واضغط دخول الإدارة وسجّل بالبريد وكلمة المرور نفسيهما.

## 3) إنشاء حسابات الموظفين
أنشئ كل مستخدم من Authentication > Users، ثم أضف UUID الخاص به في جدول `admin_users` من SQL Editor، مع اختيار دور واحد:
- `manager`: إدارة المنتجات والأسعار وواتساب وحذف المنتجات.
- `catalog_editor`: إضافة وتعديل وإخفاء المنتجات ورفع صورها، دون حذف المنتجات أو تغيير إعدادات الموقع.
- `viewer`: مشاهدة لوحة الإدارة دون تعديل.

مثال (استبدل UUID):
```sql
insert into public.admin_users(user_id, role, active)
values ('ضع-UUID-الموظف-هنا', 'catalog_editor', true)
on conflict (user_id) do update set role=excluded.role, active=true;
```

تعطيل حساب موظف:
```sql
update public.admin_users set active=false where user_id='UUID-المستخدم';
```

ملاحظة: إدارة إنشاء مستخدمي Auth تتم حالياً من لوحة Supabase، وليست من داخل الموقع.

## 4) متغيرات Vercel
في مشروع Vercel المستقل `aminos-market` > Settings > Environment Variables:
- `VITE_SUPABASE_URL`: رابط مشروع Supabase، مثل `https://PROJECT_REF.supabase.co`.
- `VITE_SUPABASE_ANON_KEY`: مفتاح Publishable الذي يبدأ بـ `sb_publishable_`.

فعّل المتغيرين على Production وPreview وDevelopment ثم أعد النشر. لا تضع أبداً `sb_secret_` أو `service_role` في متغيرات VITE أو في كود المتصفح.

## 5) النشر والاختبار
- Build command: `npm run build`
- Output directory: `dist`
- رابط Vercel المجاني: `https://aminos-market.vercel.app`

اختبر قبل إعلان الجاهزية:
1. تسجيل دخول المالك.
2. إضافة منتج وحفظه مع صورة.
3. تعديل المنتج وإخفاؤه وإظهاره.
4. التأكد أن الزائر لا يرى المنتجات المخفية.
5. التأكد أن السعر مخفي افتراضياً، ثم اختبر إظهاره وإخفاءه.
6. تأكد أن واتساب مخفي افتراضياً، ثم اختبر تشغيله وإيقافه ورقم الاتصال.
7. اختبر حسابات الموظفين حسب الأدوار.

## تنبيهات أمنية
- لا تشارك مفاتيح Secret API أو كلمة مرور قاعدة البيانات.
- مفتاح Publishable مخصص للواجهة العامة، ويجب أن تبقى سياسات RLS مفعّلة.
- رقم واتساب محفوظ في admin_private_settings ولا يقرأه إلا owner وmanager؛ الدالة العامة get_public_whatsapp لا تعيد الرقم إلا عندما يكون whatsapp_enabled مفعلاً.
- لا تعتبر الموقع جاهزاً للإطلاق التجاري قبل تشغيل ملف SQL، وإنشاء حساب المالك، وإتمام اختبارات القائمة أعلاه.
