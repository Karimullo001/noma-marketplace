export const SUPPORTED_LOCALES = ["uz", "ru", "en"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const MESSAGES = {
  uz: {
    language: "Til", sellerCabinet: "Sotuvchi kabineti",
    searchPlaceholder: "Kiyim, poyabzal, brend yoki do'kon nomini qidiring...",
    search: "Qidirish", favorites: "Saralanganlar", cart: "Savat", orders: "Buyurtmalar",
    profile: "Profil", signIn: "Kirish", logout: "Chiqish", allProducts: "Barcha mahsulotlar",
    home: "Asosiy", aiStylist: "AI Stilist", catalog: "Katalog", seller: "Sotuvchi",
    dashboard: "Boshqaruv", myStore: "Do'konim", products: "Mahsulotlar",
    addProduct: "Mahsulot qo'shish", warehouse: "Ombor", reviews: "Sharhlar",
    analytics: "Tahlil", complaints: "Shikoyatlar", support: "Yordam", settings: "Sozlamalar", active: "Faol", suspended: "To'xtatilgan",
    viewStore: "Do'konni bozorda ko'rish", workspace: "Ish maydoni",
    platformManagement: "Platforma boshqaruvi", applications: "Sotuvchi arizalari",
    stores: "Do'konlar", customers: "Xaridorlar", categories: "Kategoriyalar",
    auditLog: "Audit log", goToMarket: "Bozorga o'tish", welcome: "Xush kelibsiz",
    newProducts: "Yangi tovarlar", seeAll: "Barchasini ko'rish", discounts: "Chegirmalar",
    popularProducts: "Ommabop tovarlar", noNewProducts: "Hozircha yangi mahsulotlar qo'shilmagan.",
    all: "Barchasi", sellerSignIn: "Sotuvchi sifatida kirish",
    secureTelegramLogin: "Telegram orqali xavfsiz kirish",
    adminTelegramOnly: "Admin paneliga faqat ruxsat berilgan ikkita Telegram ID kira oladi.",
    sellerSignInHelp: "Google (Gmail) orqali kiring."
  },
  ru: {
    language: "Язык", sellerCabinet: "Кабинет продавца",
    searchPlaceholder: "Поиск одежды, обуви, бренда или магазина...",
    search: "Поиск", favorites: "Избранное", cart: "Корзина", orders: "Заказы",
    profile: "Профиль", signIn: "Войти", logout: "Выйти", allProducts: "Все товары",
    home: "Главная", aiStylist: "AI-стилист", catalog: "Каталог", seller: "Продавец",
    dashboard: "Панель управления", myStore: "Мой магазин", products: "Товары",
    addProduct: "Добавить товар", warehouse: "Склад", reviews: "Отзывы",
    analytics: "Аналитика", complaints: "Жалобы", support: "Поддержка", settings: "Настройки", active: "Активен", suspended: "Приостановлен",
    viewStore: "Посмотреть магазин на площадке", workspace: "Рабочая область",
    platformManagement: "Управление платформой", applications: "Заявки продавцов",
    stores: "Магазины", customers: "Покупатели", categories: "Категории",
    auditLog: "Журнал аудита", goToMarket: "Перейти в магазин", welcome: "Добро пожаловать",
    newProducts: "Новинки", seeAll: "Смотреть все", discounts: "Скидки",
    popularProducts: "Популярные товары", noNewProducts: "Пока нет новых товаров.",
    all: "Все", sellerSignIn: "Вход для продавцов",
    secureTelegramLogin: "Защищённый вход через Telegram",
    adminTelegramOnly: "Доступ разрешён только двум заранее авторизованным Telegram ID.",
    sellerSignInHelp: "Войдите через Google (Gmail)."
  },
  en: {
    language: "Language", sellerCabinet: "Seller dashboard",
    searchPlaceholder: "Search clothing, shoes, brands or stores...",
    search: "Search", favorites: "Favorites", cart: "Cart", orders: "Orders",
    profile: "Profile", signIn: "Sign in", logout: "Sign out", allProducts: "All products",
    home: "Home", aiStylist: "AI Stylist", catalog: "Catalog", seller: "Seller",
    dashboard: "Dashboard", myStore: "My store", products: "Products",
    addProduct: "Add product", warehouse: "Inventory", reviews: "Reviews",
    analytics: "Analytics", complaints: "Complaints", support: "Support", settings: "Settings", active: "Active", suspended: "Suspended",
    viewStore: "View store in marketplace", workspace: "Workspace",
    platformManagement: "Platform management", applications: "Seller applications",
    stores: "Stores", customers: "Customers", categories: "Categories",
    auditLog: "Audit log", goToMarket: "Go to marketplace", welcome: "Welcome",
    newProducts: "New arrivals", seeAll: "View all", discounts: "Discounts",
    popularProducts: "Popular products", noNewProducts: "No new products have been added yet.",
    all: "All", sellerSignIn: "Seller sign in",
    secureTelegramLogin: "Secure Telegram sign-in",
    adminTelegramOnly: "Only the two authorized Telegram IDs can access the admin panel.",
    sellerSignInHelp: "Sign in with Google (Gmail)."
  }
} as const;

export type TranslationKey = keyof typeof MESSAGES.uz;

export function parseLocale(value?: string | null): Locale {
  return value === "ru" || value === "en" || value === "uz" ? value : "uz";
}

export function translate(locale: Locale, key: TranslationKey): string {
  return MESSAGES[locale][key] ?? MESSAGES.uz[key] ?? key;
}
