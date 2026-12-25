# اختبار الترشيح المحلي 6.33

المرجع هو aad30d99d1cec7ef27a0e190714b4b6b8d8fabc4. لا تغييرات في التطبيق المتصل بالخدمة أو في المتن. القياس المحلي لوجود واحد على الأقل من الشواهد المعتمدة في القائمة بعد selectPool. أول نتيجة وأول خمس تخص الترتيب المدمج قبل التنويع. لا يقيس هذا اختيار النموذج الخارجي أو رضا الزوار.

|الطريقة|أول نتيجة|أول خمس|الخمسون|قائمة 150|وسيط الزمن محليًا بالمللي ثانية|
|---|---:|---:|---:|---:|---:|
|أداة الإصدار السابق|55|77|95|102|317|
|محاكاة المتصفح السابق مع فحص البصمة|56|75|97|102|326|
|النسخة المقترحة|60|80|104|110|296|

من 120 سؤالًا. فهرس القضايا السابق يخلو من حقل بصمة المتن، لذلك كان مسار المتصفح الذي يحسب البصمة يرفضه، وأداة القياس تقبله. إعادة البناء أنتجت البصمة الصحيحة دون أي تغير في بايتات الفهرس الثنائي. بالمقارنة مع الأداة ربحنا عشر حالات وخسرنا واحدة برقم 107 (ترقيم يبدأ بصفر). بالمقارنة مع محاكاة المتصفح ربحنا عشرًا وخسرنا 1 و90 و107. في مجموعة سابقة مستقلة من 22 سؤالًا ارتفع الوصول من 12 إلى 14، مع خسارة حالة واحدة. القياس في Node وليس على هاتف. التوقيت يشمل ترتيب المرشحين وتنويعهم بعد التهيئة، ويتغير بتغير حمل الجهاز.

## الطريقة

- حساب أفضل 60 لكل قناة على جميع المقاطع المسموحة قبل القطع. يضاف أول 12 المتجاوزون عتبة القناة إلى فحص القضايا. دمج جزئي بمقلوب الرتبة مع حماية أفضل 100 بعد الترتيب وحجز أماكن للبقية ضمن 150. الحماية من العقوبات تخص دفعة الدمج والترشيح المستقل.
- لكل مقطع خمسة مواضع مستقلة في فهرس مقلوب للكلمات المخففة. نستخدم أفضل تغطية مرجحة للصياغات مع متوسطها، ثم ندمج القناة مع القنوات السابقة. الزيادة الثنائية 858780 بايت. احتمالات التباس صرفي وتصادم بصمات الكلمات قائمة.
- توسيع محلي مشروط لموقفين معروفين، الرجاء في اللقاء وإدراك القيمة بعد الفقد. المثالان المرسلان اختبارات تشخيصية، ولا يدخلان في حساب التحسن كاختبارين جديدين. لا توجد معرفات إجابة مبرمجة في محرك البحث.
- إعادة استعمال حساب عقوبة التشابه أثناء التنويع. الاحتفاظ بأفضل خمس نتائج مدمجة. لم تُدرّب أوزان الطالب من جديد ولم تُستخدم سجلات زوار. أسئلة الاختبار لم تدخل في بناء الفهرس. المعيار قديم معروف، ويستحسن تأكيد التعميم على عينة جديدة قبل النشر.

## إعادة الإنتاج

Run from project root with Node 22+.

    node tools/build-propositions.mjs
    node tools/build-phrases.mjs
    node tools/test-worker.mjs
    node tools/test-offline-cache.mjs
    node tools/measure.mjs tools/v633.json
    node tools/measure.mjs tools/transfer-after.json --transfer
    node tools/verify-pools.mjs

To reproduce baselines, copy measure.mjs and transfer-22.txt into tools on the original revision in a separate checkout, with no phrase-v1.bin. Run:

    node tools/measure.mjs tools/v632.json
    NO_PROPS=1 node tools/measure.mjs tools/actual-v632.json
    NO_PROPS=1 node tools/measure.mjs tools/transfer-before.json --transfer

The simulated browser baseline matches the observed Worker rejection when Web Crypto is present. Expected corruption/fallback tests log warnings. If changing the phrase dataset, version the binary and refresh its pinned SHA-256 in worker.mjs and the service worker assets. Re-run the tests before promotion.
