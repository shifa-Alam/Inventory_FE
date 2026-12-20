/**
 * Backend error messages are English sentences. For Bangla users, the common
 * ones are rewritten here in plain Bangla that also says what to do next.
 * Anything not listed passes through unchanged (still readable English).
 */
const BN_RULES: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^Unable to reach the server/i, () => 'সার্ভারের সাথে যোগাযোগ হচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'],
  [/^Insufficient stock\. Available: ([\d.]+)/i, m => `স্টকে মাত্র ${+m[1]}টি আছে — পরিমাণ কমান।`],
  [/^Not enough stock for (.+)$/i, m => `"${m[1]}" স্টকে যথেষ্ট নেই — পরিমাণ কমান বা আগে মাল কিনে স্টকে তুলুন।`],
  [/^Credit limit exceeded/i, () => 'এই কাস্টমারের বাকির সীমা পার হয়ে যাচ্ছে — আরও কিছু টাকা নিন, বা কাস্টমারের তথ্যে গিয়ে বাকির সীমা বাড়ান।'],
  [/^Cannot deactivate: customer has an outstanding due of ([\d.,]+)/i, m => `এই কাস্টমারের কাছে ৳${m[1]} বাকি আছে — আগে বাকি আদায় করুন, তারপর নিষ্ক্রিয় করুন।`],
  [/^Paid amount exceeds (order|purchase) total/i, () => 'দেওয়া টাকা মোট বিলের চেয়ে বেশি — টাকার ঘর ঠিক করুন।'],
  [/^Discount exceeds/i, () => 'ছাড় মোট টাকার চেয়ে বেশি হতে পারে না।'],
  [/^Line discount exceeds line total for (.+)$/i, m => `"${m[1]}"-এর ছাড় ওই লাইনের দামের চেয়ে বেশি।`],
  [/^(Total \(payment \+ discount\)|Payment) exceeds due amount of ([\d.,]+)/i, m => `বাকি মাত্র ৳${m[2]} — এর বেশি নেওয়া যাবে না।`],
  [/^(Customer|Invoice|Purchase) has no outstanding due/i, () => 'এখানে কোনো বাকি নেই।'],
  [/^Amount (or discount )?must be greater than zero/i, () => 'টাকার পরিমাণ লিখুন (শূন্যের বেশি)।'],
  [/^A customer with this phone number already exists/i, () => 'এই ফোন নম্বরে আগেই একজন কাস্টমার আছে — খুঁজে সেটাই ব্যবহার করুন।'],
  [/^A product with this name already exists/i, () => 'এই নামে আগেই একটি পণ্য আছে — অন্য নাম দিন বা আগেরটা ব্যবহার করুন।'],
  [/^Barcode already exists/i, () => 'এই বারকোড অন্য একটি পণ্যে আছে।'],
  [/^(A category with this name|Category) already exists/i, () => 'এই নামে বিভাগ আগেই আছে।'],
  [/^A unit with this name already exists/i, () => 'এই নামে একক আগেই আছে।'],
  [/^(Product|Customer|Supplier|Category|Sale|Purchase|Unit|Expense|User)( \S+)? not found/i, () => 'খুঁজে পাওয়া যায়নি — হয়তো মুছে ফেলা হয়েছে। পাতাটা রিফ্রেশ করুন।'],
  [/^Supplier is deactivated/i, () => 'এই সরবরাহকারী নিষ্ক্রিয় — আগে সক্রিয় করুন।'],
  [/^This sale is already cancelled/i, () => 'এই বিক্রি আগেই বাতিল করা হয়েছে।'],
  [/^This sale was cancelled/i, () => 'বাতিল করা বিক্রির মাল ফেরত নেওয়া যায় না।'],
  [/^This sale has returns/i, () => 'এই বিক্রিতে মাল ফেরত আছে — আগে ফেরতটা বাতিল করুন।'],
  [/^This sale has recorded due-payments/i, () => 'এই বিক্রিতে বাকি আদায় হয়েছে — আগে সেটা মিটিয়ে নিন।'],
  [/^You already have an open shift/i, () => 'আপনার একটি শিফট খোলা আছে — আগে সেটা বন্ধ করুন।'],
  [/^A reminder was already sent to this customer today/i, () => 'আজ এই কাস্টমারকে আগেই মেসেজ পাঠানো হয়েছে।'],
  [/^No SMS credits left/i, () => 'SMS ব্যালেন্স শেষ — রিচার্জ করুন।'],
  [/^Invalid credentials/i, () => 'ইমেইল বা পাসওয়ার্ড ভুল।'],
  [/^Too many failed attempts\. Try again in (\d+)/i, m => `অনেকবার ভুল হয়েছে — ${m[1]} মিনিট পরে আবার চেষ্টা করুন।`],
  [/^You do not have permission/i, () => 'এই কাজের অনুমতি আপনার নেই — মালিক বা ম্যানেজারকে বলুন।'],
  [/^Nothing to refund/i, () => 'ফেরত দেওয়ার মতো কোনো টাকা নেই — রিফান্ডের ঘর ০ রাখুন।'],
  // Generic status fallbacks from the interceptor.
  [/^Invalid request\./i, () => 'কিছু তথ্য ঠিক নেই — ঘরগুলো দেখে আবার চেষ্টা করুন।'],
  [/^Please check the form/i, () => 'ফর্মের কিছু ঘর ঠিক নেই — দেখে আবার চেষ্টা করুন।'],
  [/^The requested item was not found/i, () => 'খুঁজে পাওয়া যায়নি — পাতাটা রিফ্রেশ করুন।'],
  [/^This action conflicts/i, () => 'আগের তথ্যের সাথে মিলছে না — পাতাটা রিফ্রেশ করে আবার চেষ্টা করুন।'],
  [/^The uploaded file is too large/i, () => 'ফাইলটা অনেক বড় — ছোট ফাইল দিন।'],
  [/^Too many requests/i, () => 'খুব দ্রুত চেষ্টা হচ্ছে — একটু থেমে আবার করুন।'],
  [/^A server error occurred/i, () => 'সার্ভারে সমস্যা হয়েছে — আবার চেষ্টা করুন। বারবার হলে সাপোর্টে জানান।'],
  [/^The server (is temporarily unavailable|took too long)/i, () => 'সার্ভার এখন সাড়া দিচ্ছে না — একটু পরে আবার চেষ্টা করুন।'],
  [/^Something went wrong/i, () => 'কিছু একটা সমস্যা হয়েছে — আবার চেষ্টা করুন।'],
];

export function friendlyError(message: string, lang: string | null | undefined): string {
  if (lang !== 'bn' || !message) return message;
  for (const [re, make] of BN_RULES) {
    const m = message.match(re);
    if (m) return make(m);
  }
  return message;
}
