export const UZ_MESSAGES = {
  common: {
    tempError: "Vaqtincha xatolik yuz berdi, iltimos bir daqiqadan keyin qayta urinib ko'ring.",
    unauthorized: "Avtorizatsiya talab qilinadi. Iltimos tizimga kiring.",
    forbidden: "Sizda ushbu amalni bajarish huquqi yo'q.",
    notFound: "Ma'lumot topilmadi.",
    rateLimited: "Juda ko'p so'rov yuborildi. Biroz kutib qayta urinib ko'ring.",
    invalidInput: "Kiritilgan ma'lumotlar noto'g'ri.",
    cancelled: "Amal bekor qilindi.",
  },
  auth: {
    openCustomerMiniApp: "Kirish uchun «NOMA Marketni ochish» tugmasini bosing.",
    notificationsPaused: "Telegram xabarnomalari to‘xtatildi. Hisobdan chiqish uchun NOMA ilovasidagi chiqish tugmasidan foydalaning.",
    suspended: "Sizning hisobingiz ma'muriyat tomonidan vaqtincha bloklangan.",
    notAdmin: "Administrator huquqi tasdiqlanmagan.",
  },
  orders: {
    created: "Buyurtmangiz qabul qilindi va do'konga yuborildi.",
    duplicateCheckout: "Bu savat bo'yicha buyurtma allaqachon yuborilgan.",
    emptyCart: "Savatingiz bo'sh.",
    outOfStock: "Tanlangan mahsulot yoki o'lcham omborda yetarli emas.",
    outsideHoursPrefix: "Do'kon hozir yopiq. Tasdiq do'kon ochilgandan so'ng beriladi.",
  },
  ai: {
    trialExhausted: "Bepul sinov (3 ta look) tugadi. Davom etish uchun tarif yoki paket tanlang.",
    dailyCapReached: "Bugungi kunlik limit tugadi, ertaga davom etishingiz mumkin.",
    fallbackNote: "AI vaqtincha band bo'lgani uchun katalogdan mos variantlar tanlandi (limit yechilmadi).",
  },
  admin: {
    totpRequired: "Ushbu amal uchun 2FA (TOTP) kodi talab qilinadi. /tasdiq <kod> dan foydalaning.",
    totpAlreadyEnabled: "2FA allaqachon yoqilgan. O'zgartirish uchun joriy kod yoki ikkinchi superadmin tasdig'i kerak.",
    totpInvalid: "2FA kodi noto'g'ri yoki muddati o'tgan.",
    totpSetupSuccess: "2FA muvaffaqiyatli yoqildi ✅",
  },
} as const;
