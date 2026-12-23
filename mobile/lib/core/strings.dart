/// All UI strings, English + Arabic (SRS NFR-USA-01: 100% of screens).
/// Use `context.t('key')`. Placeholders look like `{n}`.
String tr(String key, bool isAr, [Map<String, String> args = const {}]) {
  final entry = _s[key];
  var out = entry == null ? key : (isAr ? entry[1] : entry[0]);
  args.forEach((k, v) => out = out.replaceAll('{$k}', v));
  return out;
}

const Map<String, List<String>> _s = {
  // ---------------------------------------------------------------- general
  'app_name': ['PillPal', 'بيلبال'],
  'tagline': ['Share Medicines, Spread Care.', 'شارك الدواء، وانشر الرعاية.'],
  'continue': ['Continue', 'متابعة'],
  'next': ['Next', 'التالي'],
  'back': ['Back', 'رجوع'],
  'cancel': ['Cancel', 'إلغاء'],
  'confirm': ['Confirm', 'تأكيد'],
  'save': ['Save', 'حفظ'],
  'submit': ['Submit', 'إرسال'],
  'delete': ['Delete', 'حذف'],
  'edit': ['Edit', 'تعديل'],
  'close': ['Close', 'إغلاق'],
  'search': ['Search', 'بحث'],
  'optional': ['Optional', 'اختياري'],
  'required': ['This field is required', 'هذا الحقل مطلوب'],
  'km': ['km', 'كم'],
  'language': ['Language', 'اللغة'],
  'english': ['English', 'English'],
  'arabic': ['العربية', 'العربية'],
  'choose_language': ['Choose your language', 'اختر لغتك'],

  // ------------------------------------------------------------------- auth
  'welcome_title': ['Give medicine a second life', 'امنح الدواء حياة ثانية'],
  'welcome_body': [
    'Donate unused, in-date medicines or find the ones you need. Every handover goes through a licensed pharmacy or charity.',
    'تبرّع بالأدوية غير المستخدمة سارية الصلاحية أو اعثر على ما تحتاجه. كل عملية تسليم تتم عبر صيدلية مرخّصة أو جمعية خيرية.'
  ],
  'create_account': ['Create account', 'إنشاء حساب'],
  'login': ['Log in', 'تسجيل الدخول'],
  'continue_guest': ['Continue as guest', 'المتابعة كزائر'],
  'full_name': ['Full name', 'الاسم الكامل'],
  'mobile': ['Mobile number', 'رقم الهاتف'],
  'mobile_hint': ['01XXXXXXXXX', '01XXXXXXXXX'],
  'mobile_or_email': ['Mobile number or email', 'رقم الهاتف أو البريد'],
  'email': ['Email', 'البريد الإلكتروني'],
  'password': ['Password', 'كلمة المرور'],
  'confirm_password': ['Confirm password', 'تأكيد كلمة المرور'],
  'governorate': ['Governorate', 'المحافظة'],
  'err_name': ['Enter your full name', 'أدخل اسمك الكامل'],
  'err_mobile': ['Enter a valid Egyptian mobile number', 'أدخل رقم هاتف مصري صحيح'],
  'err_email': ['Enter a valid email', 'أدخل بريداً إلكترونياً صحيحاً'],
  'err_password': [
    'At least 8 characters with a letter and a number',
    '8 أحرف على الأقل وتحتوي على حرف ورقم'
  ],
  'err_password_match': ['Passwords do not match', 'كلمتا المرور غير متطابقتين'],
  'err_mobile_exists': [
    'This mobile number is already registered',
    'رقم الهاتف مسجّل بالفعل'
  ],
  'err_login': [
    'Incorrect mobile/email or password',
    'رقم الهاتف/البريد أو كلمة المرور غير صحيحة'
  ],
  'demo_login_hint': [
    'Demo account: 01000000000 / Password1',
    'حساب تجريبي: 01000000000 / Password1'
  ],
  'accept_terms_prefix': ['I accept the ', 'أوافق على '],
  'terms_of_use': ['Terms of Use', 'شروط الاستخدام'],
  'privacy_notice': ['Privacy Notice', 'إشعار الخصوصية'],
  'safety_policy': ['Medicine Safety Policy', 'سياسة سلامة الدواء'],
  'accept_all_policies': [
    'I accept the Terms of Use, Privacy Notice and Medicine Safety Policy',
    'أوافق على شروط الاستخدام وإشعار الخصوصية وسياسة سلامة الدواء'
  ],
  'err_accept_policies': [
    'You must accept the policies to continue',
    'يجب الموافقة على السياسات للمتابعة'
  ],
  'already_have_account': ['Already have an account?', 'لديك حساب بالفعل؟'],
  'no_account': ["Don't have an account?", 'ليس لديك حساب؟'],
  'forgot_password': ['Forgot password?', 'نسيت كلمة المرور؟'],
  'biometric_login': ['Unlock with biometrics', 'الدخول بالبصمة'],
  'biometric_unavailable': [
    'Biometric unlock is available on the mobile app after your first login.',
    'الدخول بالبصمة متاح في تطبيق الجوال بعد أول تسجيل دخول.'
  ],
  'enable_biometric': [
    'Enable biometric unlock on this device',
    'تفعيل الدخول بالبصمة على هذا الجهاز'
  ],
  'otp_title': ['Verify your number', 'تحقق من رقمك'],
  'otp_sent': ['We sent a 6-digit code to {m}', 'أرسلنا رمزاً من 6 أرقام إلى {m}'],
  'otp_demo_hint': ['Demo code: {c}', 'الرمز التجريبي: {c}'],
  'otp_valid_for': ['Code expires in {t}', 'ينتهي الرمز خلال {t}'],
  'otp_expired': ['The code has expired. Request a new one.', 'انتهت صلاحية الرمز. اطلب رمزاً جديداً.'],
  'otp_wrong': ['Wrong code. {n} attempt(s) left.', 'رمز خاطئ. تبقّت {n} محاولة.'],
  'otp_locked': [
    'Too many attempts. Request a new code.',
    'محاولات كثيرة. اطلب رمزاً جديداً.'
  ],
  'resend_code': ['Resend code', 'إعادة إرسال الرمز'],
  'resend_in': ['Resend in {s}s', 'إعادة الإرسال بعد {s} ث'],
  'verify': ['Verify', 'تحقق'],
  'reset_password': ['Reset password', 'إعادة تعيين كلمة المرور'],
  'reset_intro': [
    'Enter your mobile number and we will send you a code.',
    'أدخل رقم هاتفك وسنرسل لك رمزاً.'
  ],
  'send_code': ['Send code', 'إرسال الرمز'],
  'new_password': ['New password', 'كلمة المرور الجديدة'],
  'password_reset_done': [
    'Password updated. Please log in.',
    'تم تحديث كلمة المرور. يرجى تسجيل الدخول.'
  ],
  'err_mobile_not_found': ['No account with this number', 'لا يوجد حساب بهذا الرقم'],
  'login_required': ['Log in required', 'يلزم تسجيل الدخول'],
  'login_required_body': [
    'Please log in or create an account to use this feature.',
    'يرجى تسجيل الدخول أو إنشاء حساب لاستخدام هذه الميزة.'
  ],

  // -------------------------------------------------------------- navigation
  'nav_home': ['Home', 'الرئيسية'],
  'nav_find': ['Find', 'بحث'],
  'nav_donate': ['Donate', 'تبرّع'],
  'nav_requests': ['Requests', 'الطلبات'],
  'nav_profile': ['Profile', 'حسابي'],

  // -------------------------------------------------------------------- home
  'hello': ['Hello, {n}', 'مرحباً، {n}'],
  'hello_guest': ['Welcome to PillPal', 'مرحباً بك في بيلبال'],
  'home_donate_title': ['Donate a medicine', 'تبرّع بدواء'],
  'home_donate_sub': ['List an unused, sealed medicine', 'أضف دواءً مغلقاً غير مستخدم'],
  'home_find_title': ['Find a medicine', 'ابحث عن دواء'],
  'home_find_sub': ['Search approved listings near you', 'ابحث في الإعلانات المعتمدة بالقرب منك'],
  'how_it_works': ['How it works', 'كيف يعمل'],
  'step1_title': ['List', 'أضف'],
  'step1_body': ['Donor adds medicine details and photos.', 'يضيف المتبرع بيانات الدواء وصوره.'],
  'step2_title': ['Review', 'مراجعة'],
  'step2_body': ['A pharmacist reviews and approves the listing.', 'يراجع صيدلي الإعلان ويعتمده.'],
  'step3_title': ['Request', 'اطلب'],
  'step3_body': ['A seeker finds it and sends a request.', 'يجد المحتاج الدواء ويرسل طلباً.'],
  'step4_title': ['Handover', 'تسليم'],
  'step4_body': [
    'A licensed partner inspects it and hands it over.',
    'يفحصه شريك مرخّص ويسلّمه.'
  ],
  'needs_attention': ['Needs your attention', 'يحتاج إلى انتباهك'],
  'n_requests_waiting': ['{n} request(s) waiting for your answer', '{n} طلب بانتظار ردّك'],
  'n_unread': ['{n} unread notification(s)', '{n} إشعار غير مقروء'],
  'ready_collect': ['{n} medicine(s) ready for collection', '{n} دواء جاهز للاستلام'],
  'free_notice': [
    'PillPal is free. Selling or asking for payment is prohibited.',
    'بيلبال مجاني. يُمنع البيع أو طلب أي مقابل.'
  ],
  'safety_disclaimer': [
    'PillPal is not a substitute for a physician or pharmacist. Always check with a pharmacist before taking any medicine.',
    'بيلبال ليس بديلاً عن الطبيب أو الصيدلي. استشر الصيدلي دائماً قبل تناول أي دواء.'
  ],

  // ------------------------------------------------------------------ search
  'search_hint': [
    'Medicine name or active ingredient',
    'اسم الدواء أو المادة الفعالة'
  ],
  'filters': ['Filters', 'تصفية'],
  'apply': ['Apply', 'تطبيق'],
  'reset': ['Reset', 'إعادة ضبط'],
  'all_governorates': ['All governorates', 'كل المحافظات'],
  'distance_radius': ['Distance radius', 'نطاق المسافة'],
  'min_validity': ['Minimum remaining validity', 'أقل مدة صلاحية متبقية'],
  'any': ['Any', 'أي'],
  'n_months': ['{n} months', '{n} أشهر'],
  'dosage_form': ['Dosage form', 'الشكل الدوائي'],
  'all_forms': ['All forms', 'كل الأشكال'],
  'sort_by': ['Sort by', 'ترتيب حسب'],
  'sort_distance': ['Nearest', 'الأقرب'],
  'sort_expiry': ['Expiry date', 'تاريخ الانتهاء'],
  'n_results': ['{n} result(s)', '{n} نتيجة'],
  'no_results': ['No medicines found', 'لا توجد أدوية مطابقة'],
  'no_results_sub': [
    'Try a different name or widen your filters.',
    'جرّب اسماً آخر أو وسّع عوامل التصفية.'
  ],
  'recent_searches': ['Recent searches', 'عمليات بحث سابقة'],
  'privacy_location_note': [
    'For privacy, only the area and approximate distance are shown.',
    'حفاظاً على الخصوصية، تظهر المنطقة والمسافة التقريبية فقط.'
  ],

  // ----------------------------------------------------------------- listing
  'listing_details': ['Medicine details', 'تفاصيل الدواء'],
  'active_ingredient': ['Active ingredient', 'المادة الفعالة'],
  'strength': ['Strength', 'التركيز'],
  'quantity': ['Quantity', 'الكمية'],
  'expiry_date': ['Expiry date', 'تاريخ الانتهاء'],
  'batch_number': ['Batch number', 'رقم التشغيلة'],
  'storage': ['Storage', 'التخزين'],
  'packaging': ['Packaging', 'العبوة'],
  'area': ['Area', 'المنطقة'],
  'location': ['Location', 'الموقع'],
  'valid_for': ['{d} days of validity left', 'متبقٍ {d} يوماً من الصلاحية'],
  'nearest_partner': ['Nearest partner', 'أقرب شريك'],
  'working_hours': ['Working hours', 'ساعات العمل'],
  'rx_required_badge': ['Prescription required', 'يتطلب وصفة طبية'],
  'request_medicine': ['Request this medicine', 'اطلب هذا الدواء'],
  'report': ['Report', 'إبلاغ'],
  'review_note': ['Reviewer note', 'ملاحظة المراجع'],
  'photos': ['Photos', 'الصور'],
  'no_photos': ['No photos', 'لا توجد صور'],

  // -------------------------------------------------------------- add listing
  'add_medicine': ['Add medicine', 'إضافة دواء'],
  'step_n_of': ['Step {n} of {t}', 'الخطوة {n} من {t}'],
  'step_medicine': ['Medicine', 'الدواء'],
  'step_details': ['Details', 'التفاصيل'],
  'step_photos': ['Photos', 'الصور'],
  'step_confirm': ['Confirm', 'التأكيد'],
  'pick_from_catalog': ['Pick from catalog', 'اختر من الدليل'],
  'or_free_text': ['or type the name yourself', 'أو اكتب الاسم بنفسك'],
  'medicine_name': ['Medicine name', 'اسم الدواء'],
  'strength_hint': ['e.g. 500 mg', 'مثال: 500 مجم'],
  'storage_condition': ['Storage condition', 'ظروف التخزين'],
  'packaging_status': ['Packaging status', 'حالة العبوة'],
  'pickup_area': ['Approximate pickup area', 'منطقة التسليم التقريبية'],
  'drop_partner': ['Drop-off partner', 'شريك التسليم'],
  'err_quantity': ['Enter a valid quantity', 'أدخل كمية صحيحة'],
  'err_expiry_short': [
    'Expiry is too close. At least {d} days of validity are required.',
    'الصلاحية قريبة جداً. يلزم {d} يوماً على الأقل.'
  ],
  'err_restricted': [
    'This medicine is on the restricted list and cannot be listed.',
    'هذا الدواء ضمن قائمة الأدوية المقيّدة ولا يمكن إدراجه.'
  ],
  'err_expiry_missing': ['Choose the expiry date', 'اختر تاريخ الانتهاء'],
  'photo_requirements': [
    'Upload 2 to 5 photos: front of the pack, expiry date / batch, and seal condition. Max 5 MB each.',
    'ارفع من 2 إلى 5 صور: واجهة العبوة، تاريخ الانتهاء/التشغيلة، وحالة الختم. الحد الأقصى 5 ميجابايت للصورة.'
  ],
  'add_photo': ['Add photo', 'إضافة صورة'],
  'photo_too_big': ['Photo is larger than 5 MB', 'حجم الصورة أكبر من 5 ميجابايت'],
  'err_photos': ['Add at least {n} photos', 'أضف {n} صور على الأقل'],
  'photo_front': ['Front of pack', 'واجهة العبوة'],
  'photo_expiry': ['Expiry / batch', 'الصلاحية / التشغيلة'],
  'photo_seal': ['Seal', 'الختم'],
  'declaration_title': ['Declaration', 'إقرار'],
  'declaration_text': [
    'I confirm this medicine is sealed and unopened, was stored correctly, and that I legally own it.',
    'أقرّ بأن هذا الدواء مغلق وغير مفتوح، وتم تخزينه بشكل صحيح، وأنني أملكه قانونياً.'
  ],
  'err_declaration': ['You must confirm the declaration', 'يجب تأكيد الإقرار'],
  'review_summary': ['Review summary', 'ملخص المراجعة'],
  'submit_listing': ['Submit for review', 'إرسال للمراجعة'],
  'listing_submitted': ['Listing submitted', 'تم إرسال الإعلان'],
  'listing_submitted_body': [
    'A pharmacist will review it within 24 working hours. You will be notified of the result.',
    'سيراجعه صيدلي خلال 24 ساعة عمل. سيصلك إشعار بالنتيجة.'
  ],
  'my_listings': ['My listings', 'إعلاناتي'],
  'no_listings': ['You have no listings yet', 'ليس لديك إعلانات بعد'],
  'withdraw': ['Withdraw listing', 'سحب الإعلان'],
  'withdraw_body': [
    'Active requests on this listing will be cancelled.',
    'سيتم إلغاء الطلبات النشطة على هذا الإعلان.'
  ],
  'edit_after_review': [
    'Edits after approval require a new review.',
    'التعديل بعد الموافقة يتطلب مراجعة جديدة.'
  ],
  'listing_updated': ['Listing updated', 'تم تحديث الإعلان'],

  // ---------------------------------------------------------------- requests
  'my_requests': ['My requests', 'طلباتي'],
  'tab_i_requested': ['I requested', 'طلبتُ'],
  'tab_for_my_listings': ['For my listings', 'على إعلاناتي'],
  'no_requests': ['No requests yet', 'لا توجد طلبات بعد'],
  'request_form': ['Request medicine', 'طلب دواء'],
  'required_quantity': ['Required quantity', 'الكمية المطلوبة'],
  'preferred_partner': ['Preferred collection partner', 'شريك الاستلام المفضّل'],
  'upload_prescription': ['Upload prescription', 'ارفع الوصفة الطبية'],
  'prescription_added': ['Prescription attached', 'تم إرفاق الوصفة'],
  'prescription_note': [
    'This medicine requires a prescription. You will also show it at collection.',
    'هذا الدواء يتطلب وصفة طبية. ستعرضها أيضاً عند الاستلام.'
  ],
  'err_rx_required': [
    'A prescription image is required for this medicine',
    'صورة الوصفة الطبية مطلوبة لهذا الدواء'
  ],
  'err_request_limit': [
    'You reached the limit of {n} active requests.',
    'وصلت إلى الحد الأقصى وهو {n} طلبات نشطة.'
  ],
  'active_requests_count': ['Active requests: {a}/{m}', 'الطلبات النشطة: {a}/{m}'],
  'send_request': ['Send request', 'إرسال الطلب'],
  'request_sent': ['Request sent', 'تم إرسال الطلب'],
  'request_sent_body': [
    'The donor has 48 hours to answer. We will notify you.',
    'أمام المتبرع 48 ساعة للرد. سنُعلمك بالنتيجة.'
  ],
  'accept': ['Accept', 'قبول'],
  'decline': ['Decline', 'رفض'],
  'respond_within': ['Respond before {d}', 'يرجى الرد قبل {d}'],
  'from_seeker': ['From {n}', 'من {n}'],
  'cancel_request': ['Cancel request', 'إلغاء الطلب'],
  'cancel_reason': ['Reason for cancelling', 'سبب الإلغاء'],
  'reason_changed_mind': ['I no longer need it', 'لم أعد بحاجة إليه'],
  'reason_found_other': ['Found it elsewhere', 'وجدته في مكان آخر'],
  'reason_cant_reach': ["Can't reach the partner", 'لا أستطيع الوصول للشريك'],
  'reason_other': ['Other', 'سبب آخر'],
  'request_details': ['Request details', 'تفاصيل الطلب'],
  'timeline': ['Progress', 'التقدّم'],
  'show_code': ['Show code', 'عرض الرمز'],
  'dropoff_code': ['Drop-off code', 'رمز التسليم'],
  'collection_qr': ['Collection QR', 'رمز الاستلام QR'],
  'dropoff_instructions': [
    'Take the medicine to the partner below and show this code. Staff will inspect it before accepting.',
    'اذهب بالدواء إلى الشريك أدناه واعرض هذا الرمز. سيفحصه الموظف قبل القبول.'
  ],
  'collect_instructions': [
    'Show this QR code and your ID at the partner. Bring the prescription if required.',
    'اعرض رمز QR وبطاقتك الشخصية لدى الشريك. أحضر الوصفة الطبية إن لزم.'
  ],
  'code_single_use': [
    'Single use. Valid until {d}.',
    'للاستخدام مرة واحدة. صالح حتى {d}.'
  ],
  'code_not_yet': [
    'Your code will appear once the donor accepts the request.',
    'سيظهر الرمز بعد قبول المتبرع للطلب.'
  ],
  'partner': ['Partner', 'الشريك'],
  'qty': ['Qty', 'الكمية'],
  'request_cancelled_msg': ['Request cancelled', 'تم إلغاء الطلب'],
  'request_accepted_msg': ['Request accepted', 'تم قبول الطلب'],
  'request_declined_msg': ['Request declined', 'تم رفض الطلب'],

  // ----------------------------------------------------------- notifications
  'notifications': ['Notifications', 'الإشعارات'],
  'no_notifications': ['No notifications', 'لا توجد إشعارات'],
  'mark_all_read': ['Mark all as read', 'تعيين الكل كمقروء'],
  'notification_prefs': ['Notification preferences', 'تفضيلات الإشعارات'],
  'pref_push': ['Push notifications', 'الإشعارات الفورية'],
  'pref_email': ['Email', 'البريد الإلكتروني'],
  'pref_sms': ['SMS', 'الرسائل النصية'],
  'pref_mandatory': [
    'Safety notifications are always sent and cannot be turned off.',
    'إشعارات السلامة تُرسل دائماً ولا يمكن إيقافها.'
  ],
  'mandatory': ['Safety', 'سلامة'],

  // ----------------------------------------------------------------- profile
  'profile': ['Profile', 'الملف الشخصي'],
  'edit_profile': ['Edit profile', 'تعديل الملف الشخصي'],
  'profile_updated': ['Profile updated', 'تم تحديث الملف الشخصي'],
  'change_password': ['Change password', 'تغيير كلمة المرور'],
  'current_password': ['Current password', 'كلمة المرور الحالية'],
  'err_current_password': ['Current password is incorrect', 'كلمة المرور الحالية غير صحيحة'],
  'password_changed': ['Password changed', 'تم تغيير كلمة المرور'],
  'policies': ['Policies', 'السياسات'],
  'about': ['About PillPal', 'عن بيلبال'],
  'about_body': [
    'PillPal connects people who have unused, in-date medicines with people who need them. Every listing is reviewed, and every handover happens through a licensed pharmacy or registered charity.',
    'يربط بيلبال بين من لديهم أدوية غير مستخدمة سارية الصلاحية ومن يحتاجونها. كل إعلان تتم مراجعته، وكل تسليم يتم عبر صيدلية مرخّصة أو جمعية مسجّلة.'
  ],
  'logout': ['Log out', 'تسجيل الخروج'],
  'logout_confirm': ['Do you want to log out?', 'هل تريد تسجيل الخروج؟'],
  'delete_account': ['Delete my account', 'حذف حسابي'],
  'delete_account_body': [
    'Your personal data will be anonymised. Audit records are kept as required by policy. This cannot be undone.',
    'سيتم إخفاء هوية بياناتك الشخصية. تُحفظ سجلات التدقيق وفق السياسة. لا يمكن التراجع عن هذا الإجراء.'
  ],
  'verified': ['Verified', 'موثّق'],
  'demo_tools': ['Demo tools', 'أدوات العرض'],
  'demo_advance': ['Simulate next step (reviewer / partner)', 'محاكاة الخطوة التالية (مراجع / شريك)'],
  'demo_advance_done': ['Statuses advanced', 'تم تقدّم الحالات'],
  'demo_note': [
    'For the presentation only. Real status changes come from the reviewer and partner portals.',
    'للعرض فقط. التغييرات الحقيقية تأتي من بوابتي المراجع والشريك.'
  ],

  // ------------------------------------------------------------------ report
  'report_title': ['Report a problem', 'الإبلاغ عن مشكلة'],
  'report_category': ['Category', 'الفئة'],
  'report_cat_misuse': ['Suspected misuse', 'اشتباه إساءة استخدام'],
  'report_cat_sale': ['Selling / asking for money', 'بيع / طلب مقابل مادي'],
  'report_cat_unsafe': ['Unsafe or damaged medicine', 'دواء غير آمن أو تالف'],
  'report_cat_other': ['Other', 'أخرى'],
  'report_description': ['Describe the problem', 'اشرح المشكلة'],
  'report_sent': ['Report sent. Thank you.', 'تم إرسال البلاغ. شكراً لك.'],

  // ---------------------------------------------------------------- policies
  'terms_body': [
    '1. PillPal is a free service. Selling medicines or requesting payment is prohibited.\n2. Only sealed medicines in original packaging with a legible expiry date and batch number may be listed.\n3. Handover happens only through an authorised partner pharmacy or charity.\n4. Accounts that break these rules may be suspended.',
    '1. بيلبال خدمة مجانية. يُمنع بيع الأدوية أو طلب أي مقابل.\n2. يُسمح فقط بإدراج الأدوية المغلقة في عبوتها الأصلية بتاريخ انتهاء ورقم تشغيلة واضحين.\n3. يتم التسليم فقط عبر صيدلية أو جمعية شريكة معتمدة.\n4. قد يتم إيقاف الحسابات المخالفة لهذه القواعد.'
  ],
  'privacy_body': [
    'We collect only the data needed to run the service. Your exact address and phone number are never shown to other users. Personal data is handled in line with Egyptian data protection law. You can delete your account at any time.',
    'نجمع فقط البيانات اللازمة لتشغيل الخدمة. لا يظهر عنوانك الدقيق ولا رقم هاتفك لأي مستخدم آخر. تُعالج البيانات الشخصية وفق قانون حماية البيانات المصري. يمكنك حذف حسابك في أي وقت.'
  ],
  'safety_body': [
    'Restricted medicines (controlled substances, narcotics, psychotropics, cold-chain products and opened liquids) cannot be listed. PillPal does not replace a physician or pharmacist. Check with a pharmacist before taking any medicine.',
    'لا يمكن إدراج الأدوية المقيّدة (المواد الخاضعة للرقابة، المخدرات، المؤثرات العقلية، منتجات السلسلة الباردة، والسوائل المفتوحة). بيلبال ليس بديلاً عن الطبيب أو الصيدلي. استشر الصيدلي قبل تناول أي دواء.'
  ],

  // ---------------------------------------------------------- dosage / misc
  'form_tablet': ['Tablet', 'أقراص'],
  'form_capsule': ['Capsule', 'كبسولات'],
  'form_syrup': ['Syrup', 'شراب'],
  'form_injection': ['Injection', 'حقن'],
  'form_cream': ['Cream', 'كريم'],
  'form_drops': ['Drops', 'قطرة'],
  'form_inhaler': ['Inhaler', 'بخاخ'],
  'room_temp': ['Room temperature', 'درجة حرارة الغرفة'],
  'cool_dry': ['Cool and dry place', 'مكان بارد وجاف'],
  'protected_light': ['Protected from light', 'بعيداً عن الضوء'],
  'sealed_original': ['Sealed, original box', 'مغلق، في علبته الأصلية'],
  'sealed_blister': ['Sealed blister strips', 'شرائط مغلقة'],

  // ---------------------------------------------------------- listing status
  'ls_draft': ['Draft', 'مسودة'],
  'ls_pendingReview': ['Pending review', 'قيد المراجعة'],
  'ls_infoRequested': ['Info requested', 'مطلوب معلومات'],
  'ls_approved': ['Published', 'منشور'],
  'ls_reserved': ['Reserved', 'محجوز'],
  'ls_receivedByPartner': ['Received by partner', 'استلمه الشريك'],
  'ls_completed': ['Completed', 'مكتمل'],
  'ls_rejected': ['Rejected', 'مرفوض'],
  'ls_withdrawn': ['Withdrawn', 'مسحوب'],
  'ls_expired': ['Expired', 'منتهي'],
  'ls_unpublished': ['Unpublished', 'غير منشور'],

  // ---------------------------------------------------------- request status
  'rs_submitted': ['Submitted', 'تم الإرسال'],
  'rs_accepted': ['Accepted', 'مقبول'],
  'rs_awaitingDropoff': ['Awaiting drop-off', 'بانتظار التسليم للشريك'],
  'rs_readyForCollection': ['Ready for collection', 'جاهز للاستلام'],
  'rs_completed': ['Completed', 'مكتمل'],
  'rs_declined': ['Declined', 'مرفوض'],
  'rs_expired': ['Expired', 'منتهي'],
  'rs_cancelled': ['Cancelled', 'ملغي'],
  'rs_rejectedAtInspection': ['Rejected at inspection', 'رُفض عند الفحص'],

  // ------------------------------------------------- server errors (by code)
  'err_generic': ['Something went wrong. Please try again.', 'حدث خطأ ما. حاول مرة أخرى.'],
  'err_network': [
    'Cannot reach the server. Check your connection and try again.',
    'تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.'
  ],
  'err_session': ['Your session expired. Please log in again.', 'انتهت الجلسة. سجّل الدخول مرة أخرى.'],
  'err_validation': ['Some fields are invalid. Please check and retry.', 'بعض الحقول غير صحيحة. راجعها وحاول مرة أخرى.'],
  'err_forbidden': ['You are not allowed to do this.', 'غير مسموح لك بهذا الإجراء.'],
  'err_not_found': ['This item is no longer available.', 'هذا العنصر لم يعد متاحاً.'],
  'err_rate_limit': ['Too many attempts. Please wait a minute.', 'محاولات كثيرة. انتظر دقيقة وحاول مجدداً.'],
  'err_resend_wait': ['Please wait before requesting a new code.', 'انتظر قليلاً قبل طلب رمز جديد.'],
  'err_blocked': ['This account is blocked. Contact support.', 'هذا الحساب محظور. تواصل مع الدعم.'],
  'err_email_exists': ['This email is already in use.', 'هذا البريد مستخدم بالفعل.'],
  'err_expiry_server': [
    'Remaining validity is below the minimum required.',
    'الصلاحية المتبقية أقل من الحد الأدنى المطلوب.'
  ],
  'err_photo_count': ['Upload between 2 and 5 photos.', 'ارفع من 2 إلى 5 صور.'],
  'err_image_invalid': ['One of the files is not a valid image.', 'أحد الملفات ليس صورة صالحة.'],
  'err_listing_locked': [
    'This listing can no longer be changed.',
    'لا يمكن تعديل هذا الإعلان بعد الآن.'
  ],
  'err_duplicate_request': [
    'You already have an active request for this listing.',
    'لديك طلب نشط على هذا الإعلان بالفعل.'
  ],
  'err_own_listing': ['You cannot request your own listing.', 'لا يمكنك طلب إعلانك الخاص.'],
  'err_insufficient_stock': [
    'Not enough quantity left for this request.',
    'الكمية المتبقية لا تكفي لهذا الطلب.'
  ],
  'err_request_expired': ['The response window has passed.', 'انتهت مهلة الرد على الطلب.'],
  'err_request_state': [
    'This request has changed. Pull to refresh.',
    'تغيّرت حالة هذا الطلب. حدّث الصفحة.'
  ],
  'loading': ['Please wait...', 'يرجى الانتظار...'],
  'refresh': ['Refresh', 'تحديث'],
  'otp_sent_again': ['A new code was sent.', 'تم إرسال رمز جديد.'],
  'api_mode_note': [
    'Connected to the live server',
    'متصل بالخادم الحقيقي'
  ],

  // Cancel reasons the server sets by itself (shown on the request page).
  'listing_withdrawn': ['The donor withdrew the listing', 'سحب المتبرع الإعلان'],
  'listing_unpublished': ['The listing was unpublished', 'تم إيقاف نشر الإعلان'],
  'listing_rejected': ['The medicine was rejected at inspection', 'رُفض الدواء عند الفحص'],
  'donor_deleted': ['The donor deleted their account', 'حذف المتبرع حسابه'],
  'seeker_deleted': ['The seeker deleted their account', 'حذف الطالب حسابه'],

  // Added for integrated mobile release
  'err_suspended': [
    'This account is temporarily suspended. Contact support.',
    'هذا الحساب موقوف مؤقتاً. تواصل مع الدعم.'
  ],
  'err_partner_inactive': [
    'Selected partner is inactive or its license has expired.',
    'الشريك المختار غير نشط أو انتهى ترخيصه.'
  ],
  'offline_demo_banner': [
    'Offline Demo Mode (Academic Preview Only - Local Memory)',
    'وضع العرض التجريبي دون اتصال (للمعاينة الأكاديمية فقط)'
  ],
  'config_error_title': [
    'API Configuration Required',
    'يلزم ضبط عنوان الخادم'
  ],
  'config_error_body': [
    'Production builds require --dart-define=API_URL=https://... and do not use offline mock data.',
    'يتطلب إصدار الإنتاج تمرير API_URL ولا يعمل بالبيانات التجريبية.'
  ],
  'password_changed_relogin': [
    'Password updated and active sessions revoked. Please log in again.',
    'تم تغيير كلمة المرور وإلغاء الجلسات السابقة. يرجى تسجيل الدخول مجدداً.'
  ],
  'replace_photos': ['Replace photos (2-5)', 'استبدال الصور (2-5)'],
  'photos_updated': ['Listing photos updated.', 'تم تحديث صور الإعلان.'],
  'resubmit_listing': ['Resubmit for review', 'إعادة الإرسال للمراجعة'],
  'listing_resubmitted': [
    'Listing resubmitted and is back in the review queue.',
    'تمت إعادة إرسال الإعلان للمراجعة.'
  ],
  'review_history': ['Review history', 'سجل المراجعات'],
};
