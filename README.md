# Radiation Dose Simulation & Analysis System

A static, offline-capable research web app (Arabic RTL, with English) that shows percentage depth dose (PDD) versus depth from published beam data, a reference chest thickness by age group, and published estimates of dispersed dose to neighbouring organs by phantom age.

**Research tool only. Not for therapeutic decisions before scientific verification.**

- **Research and concept:** Fatima Abdullah Abeed
- **Design and development:** Bilal Abdullah Abeed
- **Live site:** https://radiation-dose-simulator.chahoumibilal.workers.dev
- **Archive (DOI, all versions):** https://doi.org/10.5281/zenodo.24648263

## What it does

- Computes PDD at a chosen depth by linear interpolation of published points (no extrapolation; out-of-range depths give an explicit error).
- Shows dataset source, status of every number (documented / read from graph / computed / experimental) and its reference.
- Shows dispersed-dose ratios from published Monte Carlo studies (ORNL phantoms) for several tumour sites. These do not change the PDD result and are not treatment doses.
- Printable report (save as PDF from the browser) and PWA (works offline after the first visit).

## Run locally

```
npm test
npx --yes http-server -p 8080 -c-1
node scripts/validate-data.mjs
```

Then open http://127.0.0.1:8080. No build step; all computation runs in the browser.

## License

Code: MIT (see LICENSE). Data files and references follow the licences and terms of their published sources (see data/references.json); they are cited, not relicensed here.

---

# نظام محاكاة وتحليل نسبة الجرعة الإشعاعية

موقع ثابت بحثي يعمل دون اتصال (عربي RTL مع الإنجليزية) يعرض نسبة الجرعة العميقة (PDD) مقابل العمق من بيانات حزم منشورة، ومرجع سمك الصدر بحسب فئة العمر، وتقديرات منشورة للجرعة المتشتتة إلى الأعضاء المجاورة بحسب عمر الفانتوم.

**أداة بحثية، لا تُستخدم لقرارات علاجية قبل التحقق العلمي.**

- **الفكرة والبحث:** فاطمة عبدالله عبيد
- **التصميم والتطوير:** بلال عبدالله عبيد
- **الموقع المباشر:** https://radiation-dose-simulator.chahoumibilal.workers.dev
- **الأرشيف (DOI لكل الإصدارات):** https://doi.org/10.5281/zenodo.24648263

## ماذا يفعل

- يحسب PDD عند العمق المدخل بالاستيفاء الخطي بين نقاط منشورة (بلا استقراء، والعمق خارج النطاق يعطي خطأً صريحاً).
- يعرض مصدر مجموعة البيانات وحالة كل رقم (موثّق / مقروء من رسم / محسوب / تجريبي) ومرجعه.
- يعرض نسب الجرعة المتشتتة من دراسات Monte Carlo منشورة (فانتومات ORNL) لعدة مواضع للورم. وهي لا تغيّر نتيجة PDD وليست جرعة علاج.
- تقرير للطباعة (يُحفظ PDF من المتصفح) وتطبيق PWA يعمل دون اتصال بعد أول زيارة.

## التشغيل محلياً

الأوامر نفسها أعلاه، ثم افتح http://127.0.0.1:8080. لا خطوة بناء، والحساب كله في المتصفح.

## الترخيص

الشيفرة: MIT (انظر LICENSE). ملفات البيانات والمراجع تتبع تراخيص وشروط مصادرها المنشورة (انظر data/references.json)، وهي مُستشهَد بها وليست مُعاد ترخيصها هنا.
