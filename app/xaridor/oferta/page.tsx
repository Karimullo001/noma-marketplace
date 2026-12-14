import Link from "next/link";
export default function Terms(){
  return <article className="mx-auto max-w-2xl space-y-4 p-5 text-sm">
    <h1 className="text-xl font-bold">NOMA · Buyurtma va maxfiylik shartlari</h1>
    <p>14.12.2026. NOMA orqali har bir do‘kon bilan alohida buyurtma tuzasiz. Mahsulotni do‘kon sotadi. Narx, sotuvchi va aloqa ma’lumotlarini mahsulot hamda do‘kon sahifasida tekshiring.</p>
    <h2 className="font-bold">To‘lov va taksi</h2>
    <p>Yetkazishda sotuvchi taksi narxini qo‘shib, yakuniy summani ko‘rsatadi. Jami summani tekshiring. Rozi bo‘lmasangiz, to‘lovdan oldin buyurtmani bekor qiling. Faqat buyurtmada ko‘rsatilgan sotuvchi kartasiga o‘tkazing va bank operatsiyasi raqamini kiriting. Sotuvchi tushumni o‘zi tekshiradi. NOMA mahsulot pulini qabul qilmaydi.</p>
    <p>Sotuvchi taksini chaqiradi va yo‘l haqini to‘laydi. Haydovchi faqat mahsulotni olib boradi. Unga pul, bank kodi yoki karta ma’lumotlarini bermang. Mahsulotni olgachgina qabul qilganingizni tasdiqlang.</p>
    <h2 className="font-bold">Do‘kondan olish</h2>
    <p>Karta yoki naqd pul bilan to‘lang. Buyurtma tayyor bo‘lgach, to‘lanmagan mahsulot do‘konning ikki ish soatiga band qilinadi. To‘rt xonali kodni faqat do‘konda mahsulotni olayotganda sotuvchiga ayting.</p>
    <h2 className="font-bold">Bekor qilish va qaytarish</h2>
    <p>Buyurtmalar bo‘limida sotuvchi tayyorlashni boshlashidan oldin bekor qilishingiz mumkin. To‘lov tekshiruvda yoki tasdiqlangan bo‘lsa, sotuvchi bilan bog‘laning. Bir xil to‘lovni qaytadan yubormang.</p>
    <p>Mahsulotni olgach, Buyurtmalar orqali qaytarish so‘rovini yuboring. Uch kun ichida so‘rov sotuvchiga, keyin esa administratorga ko‘rib chiqish uchun yuboriladi. Sotuvchining javob muddati 48 soat. Nizo bo‘lsa administratorga yuboring. Pulni sotuvchi qaytaradi. Pul tushganini tekshirgachgina tasdiqlang. Ushbu jarayon iste’molchi huquqlarini cheklamaydi.</p>
    <h2 className="font-bold">Ma’lumotlar</h2>
    <p>Hisob, Telegram identifikatori, telefon, buyurtma, tanlangan manzil va to‘lov raqami kirish, buyurtmani bajarish va nizolarni tekshirish uchun saqlanadi. Sotuvchi o‘z buyurtmasini, administrator tegishli arizalarni ko‘radi. Yetkazish uchun sotuvchi haydovchiga manzil va aloqa raqamini beradi. Telegram orqali holat xabarlari kelishi mumkin. PIN, CVV yoki SMS kodini yubormang.</p>
    <p>Buyurtma bo‘yicha sotuvchiga do‘kon sahifasidagi telefon orqali, ma’lumotlar yoki shikoyat bo‘yicha <Link className="underline" href="/xaridor/profil">profil orqali</Link> murojaat qiling.</p>
    <Link href="/xaridor/buyurtma" className="underline">Buyurtmaga qaytish</Link>
  </article>;
}
