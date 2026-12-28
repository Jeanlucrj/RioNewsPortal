import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { ptBR, enUS, es, it, fr, ru, zhCN, hi } from "date-fns/locale";
import type { Locale } from "date-fns";
import type { NewsArticle, NewsCategory } from "@shared/schema";
import { queryClient } from "./queryClient";

import {
  articleLocales,
  CATEGORY_LABELS,
  isSupportedLang,
  type SupportedLang,
} from "@shared/article-languages";
export type { SupportedLang } from "@shared/article-languages";

const STORAGE_KEY = "ddc_lang";

const DATE_LOCALES: Record<SupportedLang, Locale> = {
  pt: ptBR,
  en: enUS,
  es,
  it,
  fr,
  ru,
  zh: zhCN,
  hi,
};

const MESSAGES: Record<SupportedLang, Record<string, string>> = {
  pt: {
    "nav.home": "Início",
    "nav.search": "Buscar",
    "nav.menu": "Menu",
    "ticker.latest": "Últimas",
    "ticker.sports": "Esportes",
    "home.recent": "Notícias Recentes",
    "home.newsroomSection": "Da Redação · Exclusivos",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Guias do Rio",
    "home.guidesSubtitle": "Roteiros permanentes e atualizados pela Redação para aproveitar o melhor do Rio",
    "home.guidesBadge": "Guia Completo",
    "home.mostRead": "Mais Lidas",
    "home.events": "Agenda de Eventos",
    "home.readMore": "Ler Notícia",
    "home.ourNewsroom": "Nossa Redação",
    "home.featured": "Destaque",
    "home.read": "leitura",
    "home.reads": "leituras",
    "page.prev": "Anterior",
    "page.next": "Próxima",
    "page.loading": "Carregando...",
    "cat.subtitle": "As últimas notícias sobre {cat} no Rio de Janeiro",
    "cat.newest": "Mais Recentes",
    "cat.popular": "Mais Lidas",
    "cat.news_one": "notícia",
    "cat.news_many": "notícias",
    "cat.empty": "Nenhuma notícia encontrada nesta categoria",
    "art.notFound": "Notícia não encontrada",
    "art.source": "Fonte",
    "art.by": "Por",
    "art.viewOriginal": "Ver fonte original",
    "art.share": "Compartilhar:",
    "art.copied": "Copiado!",
    "art.copyLink": "Copiar link",
    "art.readOriginalPrompt": "Leia a matéria completa na fonte original:",
    "art.readOriginalBtn": "Ver notícia original",
    "art.related": "Veja também",
    "art.translating": "Traduzindo...",
    "art.minRead": "min de leitura",
    "art.fontSize": "Tamanho da letra",
    "search.placeholder": "Buscar notícias...",
    "search.minChars": "Digite pelo menos 3 caracteres para buscar",
    "search.noResults": "Nenhum resultado encontrado",
    "footer.tagline": "Seu portal de notícias sobre cultura, esportes, shows e vida noturna no Rio de Janeiro.",
    "footer.categories": "Categorias",
    "footer.guides": "Guias do Rio",
    "footer.social": "Redes Sociais",
    "footer.newsletter": "Newsletter",
    "footer.newsletterDesc": "Receba as últimas notícias do Rio",
    "footer.emailPlaceholder": "Seu email",
    "footer.subscribe": "Assinar",
    "footer.rights": "Todos os direitos reservados.",
    "footer.about": "Sobre Nós",
    "footer.contact": "Contato",
    "footer.privacy": "Política de Privacidade",
    "footer.terms": "Termos de Uso",
    "footer.invalidEmail": "E-mail inválido",
    "footer.invalidEmailDesc": "Por favor, insira um e-mail válido.",
    "footer.subSuccess": "Sucesso!",
    "footer.subSuccessDesc": "Você foi inscrito na nossa newsletter.",
    "footer.subError": "Erro",
    "footer.subErrorDesc": "Não foi possível realizar a inscrição. Tente novamente.",
    "ad.label": "Publicidade",
    "video.badge": "Redação · Vídeo",
    "event.at": "às",
    "event.tickets": "Ingressos",
  },
  en: {
    "nav.home": "Home",
    "nav.search": "Search",
    "nav.menu": "Menu",
    "ticker.latest": "Breaking",
    "ticker.sports": "Sports",
    "home.recent": "Latest News",
    "home.newsroomSection": "From Our Newsroom",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Rio de Janeiro Guides",
    "home.guidesSubtitle": "Permanent newsroom guides to make the most of Rio de Janeiro",
    "home.guidesBadge": "Complete Guide",
    "home.mostRead": "Most Read",
    "home.events": "Events Calendar",
    "home.readMore": "Read Article",
    "home.ourNewsroom": "Our Newsroom",
    "home.featured": "Featured",
    "home.read": "view",
    "home.reads": "views",
    "page.prev": "Previous",
    "page.next": "Next",
    "page.loading": "Loading...",
    "cat.subtitle": "The latest {cat} news in Rio de Janeiro",
    "cat.newest": "Latest",
    "cat.popular": "Most Read",
    "cat.news_one": "article",
    "cat.news_many": "articles",
    "cat.empty": "No articles found in this category",
    "art.notFound": "Article not found",
    "art.source": "Source",
    "art.by": "By",
    "art.viewOriginal": "View original source",
    "art.share": "Share:",
    "art.copied": "Copied!",
    "art.copyLink": "Copy link",
    "art.readOriginalPrompt": "Read the full story at the original source:",
    "art.readOriginalBtn": "View original article",
    "art.related": "Related stories",
    "art.translating": "Translating...",
    "art.minRead": "min read",
    "art.fontSize": "Text size",
    "search.placeholder": "Search news...",
    "search.minChars": "Type at least 3 characters to search",
    "search.noResults": "No results found",
    "footer.tagline": "Your Rio de Janeiro news portal covering culture, sports, concerts, and nightlife.",
    "footer.categories": "Categories",
    "footer.guides": "Rio Guides",
    "footer.social": "Social Media",
    "footer.newsletter": "Newsletter",
    "footer.newsletterDesc": "Get the latest news from Rio",
    "footer.emailPlaceholder": "Your email",
    "footer.subscribe": "Subscribe",
    "footer.rights": "All rights reserved.",
    "footer.about": "About Us",
    "footer.contact": "Contact",
    "footer.privacy": "Privacy Policy",
    "footer.terms": "Terms of Use",
    "footer.invalidEmail": "Invalid email",
    "footer.invalidEmailDesc": "Please enter a valid email address.",
    "footer.subSuccess": "Success!",
    "footer.subSuccessDesc": "You are now subscribed to our newsletter.",
    "footer.subError": "Error",
    "footer.subErrorDesc": "Could not subscribe right now. Please try again.",
    "ad.label": "Advertisement",
    "video.badge": "Newsroom · Video",
    "event.at": "at",
    "event.tickets": "Tickets",
  },
  es: {
    "nav.home": "Inicio",
    "nav.search": "Buscar",
    "nav.menu": "Menú",
    "ticker.latest": "Última Hora",
    "ticker.sports": "Deportes",
    "home.recent": "Últimas Noticias",
    "home.newsroomSection": "De Nuestra Redacción",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Guías de Río de Janeiro",
    "home.guidesSubtitle": "Guías permanentes de la Redacción para disfrutar lo mejor de Río",
    "home.guidesBadge": "Guía Completa",
    "home.mostRead": "Más Leídas",
    "home.events": "Agenda de Eventos",
    "home.readMore": "Leer Noticia",
    "home.ourNewsroom": "Nuestra Redacción",
    "home.featured": "Destacado",
    "home.read": "lectura",
    "home.reads": "lecturas",
    "page.prev": "Anterior",
    "page.next": "Siguiente",
    "page.loading": "Cargando...",
    "cat.subtitle": "Las últimas noticias de {cat} en Río de Janeiro",
    "cat.newest": "Más Recientes",
    "cat.popular": "Más Leídas",
    "cat.news_one": "noticia",
    "cat.news_many": "noticias",
    "cat.empty": "No se encontraron noticias en esta categoría",
    "art.notFound": "Noticia no encontrada",
    "art.source": "Fuente",
    "art.by": "Por",
    "art.viewOriginal": "Ver fuente original",
    "art.share": "Compartir:",
    "art.copied": "¡Copiado!",
    "art.copyLink": "Copiar enlace",
    "art.readOriginalPrompt": "Lee la noticia completa en la fuente original:",
    "art.readOriginalBtn": "Ver noticia original",
    "art.related": "Ver también",
    "art.translating": "Traduciendo...",
    "art.minRead": "min de lectura",
    "art.fontSize": "Tamaño de letra",
    "search.placeholder": "Buscar noticias...",
    "search.minChars": "Escribe al menos 3 caracteres para buscar",
    "search.noResults": "No se encontraron resultados",
    "footer.tagline": "Tu portal de noticias sobre cultura, deportes, shows y vida nocturna en Río de Janeiro.",
    "footer.categories": "Categorías",
    "footer.guides": "Guías de Río",
    "footer.social": "Redes Sociales",
    "footer.newsletter": "Boletín",
    "footer.newsletterDesc": "Recibe las últimas noticias de Río",
    "footer.emailPlaceholder": "Tu correo",
    "footer.subscribe": "Suscribirse",
    "footer.rights": "Todos los derechos reservados.",
    "footer.about": "Sobre Nosotros",
    "footer.contact": "Contacto",
    "footer.privacy": "Política de Privacidad",
    "footer.terms": "Términos de Uso",
    "footer.invalidEmail": "Correo inválido",
    "footer.invalidEmailDesc": "Por favor, ingresa un correo válido.",
    "footer.subSuccess": "¡Éxito!",
    "footer.subSuccessDesc": "Te suscribiste a nuestro boletín.",
    "footer.subError": "Error",
    "footer.subErrorDesc": "No se pudo completar la suscripción. Intenta nuevamente.",
    "ad.label": "Publicidad",
    "video.badge": "Redacción · Video",
    "event.at": "a las",
    "event.tickets": "Entradas",
  },
  it: {
    "nav.home": "Home",
    "nav.search": "Cerca",
    "nav.menu": "Menu",
    "ticker.latest": "Ultime",
    "ticker.sports": "Sport",
    "home.recent": "Ultime Notizie",
    "home.newsroomSection": "Dalla Redazione",
    "home.newsroomBadge": "Originale",
    "home.guidesSection": "Guide di Rio de Janeiro",
    "home.guidesSubtitle": "Guide permanenti della redazione per vivere al meglio Rio de Janeiro",
    "home.guidesBadge": "Guida Completa",
    "home.mostRead": "Più Lette",
    "home.events": "Agenda Eventi",
    "home.readMore": "Leggi Notizia",
    "home.ourNewsroom": "La Nostra Redazione",
    "home.featured": "In evidenza",
    "home.read": "lettura",
    "home.reads": "letture",
    "page.prev": "Precedente",
    "page.next": "Successiva",
    "page.loading": "Caricamento...",
    "cat.subtitle": "Le ultime notizie su {cat} a Rio de Janeiro",
    "cat.newest": "Più Recenti",
    "cat.popular": "Più Lette",
    "cat.news_one": "notizia",
    "cat.news_many": "notizie",
    "cat.empty": "Nessuna notizia trovata in questa categoria",
    "art.notFound": "Notizia non trovata",
    "art.source": "Fonte",
    "art.by": "Di",
    "art.viewOriginal": "Vedi fonte originale",
    "art.share": "Condividi:",
    "art.copied": "Copiato!",
    "art.copyLink": "Copia link",
    "art.readOriginalPrompt": "Leggi l'articolo completo alla fonte originale:",
    "art.readOriginalBtn": "Vedi notizia originale",
    "art.related": "Vedi anche",
    "art.translating": "Traduzione...",
    "art.minRead": "min di lettura",
    "art.fontSize": "Dimensione testo",
    "search.placeholder": "Cerca notizie...",
    "search.minChars": "Inserisci almeno 3 caratteri per cercare",
    "search.noResults": "Nessun risultato trovato",
    "footer.tagline": "Il tuo portale di notizie su cultura, sport, concerti e vita notturna a Rio de Janeiro.",
    "footer.categories": "Categorie",
    "footer.guides": "Guide di Rio",
    "footer.social": "Social",
    "footer.newsletter": "Newsletter",
    "footer.newsletterDesc": "Ricevi le ultime notizie da Rio",
    "footer.emailPlaceholder": "La tua email",
    "footer.subscribe": "Iscriviti",
    "footer.rights": "Tutti i diritti riservati.",
    "footer.about": "Chi Siamo",
    "footer.contact": "Contatti",
    "footer.privacy": "Privacy",
    "footer.terms": "Termini d'Uso",
    "footer.invalidEmail": "Email non valida",
    "footer.invalidEmailDesc": "Inserisci un indirizzo email valido.",
    "footer.subSuccess": "Fatto!",
    "footer.subSuccessDesc": "Sei iscritto alla nostra newsletter.",
    "footer.subError": "Errore",
    "footer.subErrorDesc": "Impossibile iscriversi ora. Riprova.",
    "ad.label": "Pubblicità",
    "video.badge": "Redazione · Video",
    "event.at": "alle",
    "event.tickets": "Biglietti",
  },
  fr: {
    "nav.home": "Accueil",
    "nav.search": "Rechercher",
    "nav.menu": "Menu",
    "ticker.latest": "Dernière heure",
    "ticker.sports": "Sports",
    "home.recent": "Dernières Actualités",
    "home.newsroomSection": "De Notre Rédaction",
    "home.newsroomBadge": "Original",
    "home.guidesSection": "Guides de Rio de Janeiro",
    "home.guidesSubtitle": "Guides permanents de la rédaction pour profiter au mieux de Rio",
    "home.guidesBadge": "Guide Complet",
    "home.mostRead": "Les Plus Lus",
    "home.events": "Agenda des Événements",
    "home.readMore": "Lire l'article",
    "home.ourNewsroom": "Notre Rédaction",
    "home.featured": "À la une",
    "home.read": "lecture",
    "home.reads": "lectures",
    "page.prev": "Précédent",
    "page.next": "Suivant",
    "page.loading": "Chargement...",
    "cat.subtitle": "Les dernières actualités {cat} à Rio de Janeiro",
    "cat.newest": "Plus Récents",
    "cat.popular": "Plus Lus",
    "cat.news_one": "article",
    "cat.news_many": "articles",
    "cat.empty": "Aucun article trouvé dans cette rubrique",
    "art.notFound": "Article introuvable",
    "art.source": "Source",
    "art.by": "Par",
    "art.viewOriginal": "Voir la source originale",
    "art.share": "Partager :",
    "art.copied": "Copié !",
    "art.copyLink": "Copier le lien",
    "art.readOriginalPrompt": "Lisez l'article complet sur la source originale :",
    "art.readOriginalBtn": "Voir l'article original",
    "art.related": "À lire aussi",
    "art.translating": "Traduction...",
    "art.minRead": "min de lecture",
    "art.fontSize": "Taille du texte",
    "search.placeholder": "Rechercher des actualités...",
    "search.minChars": "Saisissez au moins 3 caractères",
    "search.noResults": "Aucun résultat trouvé",
    "footer.tagline": "Votre portail d'actualités sur la culture, le sport, les concerts et la vie nocturne à Rio.",
    "footer.categories": "Catégories",
    "footer.guides": "Guides de Rio",
    "footer.social": "Réseaux Sociaux",
    "footer.newsletter": "Newsletter",
    "footer.newsletterDesc": "Recevez les dernières nouvelles de Rio",
    "footer.emailPlaceholder": "Votre e-mail",
    "footer.subscribe": "S'abonner",
    "footer.rights": "Tous droits réservés.",
    "footer.about": "À propos",
    "footer.contact": "Contact",
    "footer.privacy": "Confidentialité",
    "footer.terms": "Conditions",
    "footer.invalidEmail": "E-mail invalide",
    "footer.invalidEmailDesc": "Veuillez saisir une adresse e-mail valide.",
    "footer.subSuccess": "Succès !",
    "footer.subSuccessDesc": "Vous êtes inscrit à notre newsletter.",
    "footer.subError": "Erreur",
    "footer.subErrorDesc": "Inscription impossible pour le moment. Réessayez.",
    "ad.label": "Publicité",
    "video.badge": "Rédaction · Vidéo",
    "event.at": "à",
    "event.tickets": "Billets",
  },
  ru: {
    "nav.home": "Главная",
    "nav.search": "Поиск",
    "nav.menu": "Меню",
    "ticker.latest": "Срочно",
    "ticker.sports": "Спорт",
    "home.recent": "Последние новости",
    "home.newsroomSection": "От редакции",
    "home.newsroomBadge": "Оригинал",
    "home.guidesSection": "Гиды по Рио-де-Жанейро",
    "home.guidesSubtitle": "Актуальные гиды редакции, чтобы провести время в Рио на максимум",
    "home.guidesBadge": "Полный гид",
    "home.mostRead": "Самые читаемые",
    "home.events": "Афиша событий",
    "home.readMore": "Читать",
    "home.ourNewsroom": "Наша редакция",
    "home.featured": "Главное",
    "home.read": "просмотр",
    "home.reads": "просмотров",
    "page.prev": "Назад",
    "page.next": "Далее",
    "page.loading": "Загрузка...",
    "cat.subtitle": "Последние новости в разделе «{cat}» в Рио-де-Жанейро",
    "cat.newest": "Свежие",
    "cat.popular": "Популярные",
    "cat.news_one": "новость",
    "cat.news_many": "новостей",
    "cat.empty": "В этом разделе пока нет новостей",
    "art.notFound": "Новость не найдена",
    "art.source": "Источник",
    "art.by": "Автор",
    "art.viewOriginal": "Открыть источник",
    "art.share": "Поделиться:",
    "art.copied": "Скопировано!",
    "art.copyLink": "Копировать ссылку",
    "art.readOriginalPrompt": "Читайте полную статью в оригинале:",
    "art.readOriginalBtn": "Оригинал статьи",
    "art.related": "Читайте также",
    "art.translating": "Перевод...",
    "art.minRead": "мин чтения",
    "art.fontSize": "Размер шрифта",
    "search.placeholder": "Поиск новостей...",
    "search.minChars": "Введите минимум 3 символа для поиска",
    "search.noResults": "Ничего не найдено",
    "footer.tagline": "Новости Рио-де-Жанейро: культура, спорт, концерты и ночная жизнь.",
    "footer.categories": "Разделы",
    "footer.guides": "Гиды по Рио",
    "footer.social": "Соцсети",
    "footer.newsletter": "Рассылка",
    "footer.newsletterDesc": "Получайте свежие новости Рио",
    "footer.emailPlaceholder": "Ваш email",
    "footer.subscribe": "Подписаться",
    "footer.rights": "Все права защищены.",
    "footer.about": "О нас",
    "footer.contact": "Контакты",
    "footer.privacy": "Конфиденциальность",
    "footer.terms": "Условия",
    "footer.invalidEmail": "Неверный email",
    "footer.invalidEmailDesc": "Введите корректный адрес электронной почты.",
    "footer.subSuccess": "Готово!",
    "footer.subSuccessDesc": "Вы подписаны на рассылку.",
    "footer.subError": "Ошибка",
    "footer.subErrorDesc": "Не удалось оформить подписку. Попробуйте позже.",
    "ad.label": "Реклама",
    "video.badge": "Редакция · Видео",
    "event.at": "в",
    "event.tickets": "Билеты",
  },
  zh: {
    "nav.home": "首页",
    "nav.search": "搜索",
    "nav.menu": "菜单",
    "ticker.latest": "快讯",
    "ticker.sports": "体育",
    "home.recent": "最新资讯",
    "home.newsroomSection": "编辑部原创",
    "home.newsroomBadge": "原创",
    "home.guidesSection": "里约热内卢指南",
    "home.guidesSubtitle": "编辑部持续更新的里约实用指南",
    "home.guidesBadge": "完整指南",
    "home.mostRead": "热门阅读",
    "home.events": "活动日历",
    "home.readMore": "阅读全文",
    "home.ourNewsroom": "我们的编辑部",
    "home.featured": "焦点",
    "home.read": "次阅读",
    "home.reads": "次阅读",
    "page.prev": "上一页",
    "page.next": "下一页",
    "page.loading": "加载中...",
    "cat.subtitle": "里约热内卢最新{cat}资讯",
    "cat.newest": "最新",
    "cat.popular": "最热",
    "cat.news_one": "篇资讯",
    "cat.news_many": "篇资讯",
    "cat.empty": "该栏目暂无资讯",
    "art.notFound": "未找到文章",
    "art.source": "来源",
    "art.by": "作者",
    "art.viewOriginal": "查看原文",
    "art.share": "分享：",
    "art.copied": "已复制！",
    "art.copyLink": "复制链接",
    "art.readOriginalPrompt": "请在原始来源阅读完整报道：",
    "art.readOriginalBtn": "查看原文",
    "art.related": "相关阅读",
    "art.translating": "正在翻译...",
    "art.minRead": "分钟阅读",
    "art.fontSize": "字号",
    "search.placeholder": "搜索新闻...",
    "search.minChars": "请输入至少3个字符",
    "search.noResults": "未找到相关结果",
    "footer.tagline": "里约热内卢新闻门户：文化、体育、演出与夜生活。",
    "footer.categories": "栏目",
    "footer.guides": "里约指南",
    "footer.social": "社交媒体",
    "footer.newsletter": "订阅简报",
    "footer.newsletterDesc": "获取里约最新消息",
    "footer.emailPlaceholder": "您的邮箱",
    "footer.subscribe": "订阅",
    "footer.rights": "版权所有。",
    "footer.about": "关于我们",
    "footer.contact": "联系我们",
    "footer.privacy": "隐私政策",
    "footer.terms": "使用条款",
    "footer.invalidEmail": "邮箱无效",
    "footer.invalidEmailDesc": "请输入有效的电子邮箱地址。",
    "footer.subSuccess": "成功！",
    "footer.subSuccessDesc": "您已成功订阅我们的新闻简报。",
    "footer.subError": "错误",
    "footer.subErrorDesc": "暂时无法订阅，请稍后重试。",
    "ad.label": "广告",
    "video.badge": "编辑部 · 视频",
    "event.at": "",
    "event.tickets": "购票",
  },
  hi: {
    "nav.home": "होम",
    "nav.search": "खोजें",
    "nav.menu": "मेनू",
    "ticker.latest": "ताज़ा खबर",
    "ticker.sports": "खेल",
    "home.recent": "ताज़ा समाचार",
    "home.newsroomSection": "हमारे न्यूज़रूम से",
    "home.newsroomBadge": "मूल",
    "home.guidesSection": "रियो डी जनेरियो गाइड",
    "home.guidesSubtitle": "रियो का भरपूर आनंद लेने के लिए अपडेटेड गाइड",
    "home.guidesBadge": "संपूर्ण गाइड",
    "home.mostRead": "सबसे अधिक पढ़े गए",
    "home.events": "इवेंट कैलेंडर",
    "home.readMore": "पढ़ें",
    "home.ourNewsroom": "हमारा न्यूज़रूम",
    "home.featured": "प्रमुख",
    "home.read": "पढ़ा गया",
    "home.reads": "बार पढ़ा गया",
    "page.prev": "पिछला",
    "page.next": "अगला",
    "page.loading": "लोड हो रहा है...",
    "cat.subtitle": "रियो डी जनेरियो में {cat} की ताज़ा खबरें",
    "cat.newest": "नवीनतम",
    "cat.popular": "लोकप्रिय",
    "cat.news_one": "खबर",
    "cat.news_many": "खबरें",
    "cat.empty": "इस श्रेणी में कोई खबर नहीं मिली",
    "art.notFound": "लेख नहीं मिला",
    "art.source": "स्रोत",
    "art.by": "लेखक",
    "art.viewOriginal": "मूल स्रोत देखें",
    "art.share": "शेयर करें:",
    "art.copied": "कॉपी हो गया!",
    "art.copyLink": "लिंक कॉपी करें",
    "art.readOriginalPrompt": "पूरी खबर मूल स्रोत पर पढ़ें:",
    "art.readOriginalBtn": "मूल खबर देखें",
    "art.related": "यह भी पढ़ें",
    "art.translating": "अनुवाद हो रहा है...",
    "art.minRead": "मिनट पढ़ें",
    "art.fontSize": "फ़ॉन्ट आकार",
    "search.placeholder": "समाचार खोजें...",
    "search.minChars": "खोजने के लिए कम से कम 3 अक्षर लिखें",
    "search.noResults": "कोई परिणाम नहीं मिला",
    "footer.tagline": "रियो डी जनेरियो का न्यूज़ पोर्टल — संस्कृति, खेल, कॉन्सर्ट और नाइटलाइफ़।",
    "footer.categories": "श्रेणियाँ",
    "footer.guides": "रियो गाइड",
    "footer.social": "सोशल मीडिया",
    "footer.newsletter": "न्यूज़लेटर",
    "footer.newsletterDesc": "रियो की ताज़ा खबरें प्राप्त करें",
    "footer.emailPlaceholder": "आपका ईमेल",
    "footer.subscribe": "सदस्य बनें",
    "footer.rights": "सर्वाधिकार सुरक्षित।",
    "footer.about": "हमारे बारे में",
    "footer.contact": "संपर्क",
    "footer.privacy": "गोपनीयता नीति",
    "footer.terms": "उपयोग की शर्तें",
    "footer.invalidEmail": "अमान्य ईमेल",
    "footer.invalidEmailDesc": "कृपया एक मान्य ईमेल पता दर्ज करें।",
    "footer.subSuccess": "सफल!",
    "footer.subSuccessDesc": "आप हमारे न्यूज़लेटर से जुड़ गए हैं।",
    "footer.subError": "त्रुटि",
    "footer.subErrorDesc": "अभी सदस्यता नहीं हो सकी। कृपया पुनः प्रयास करें।",
    "ad.label": "विज्ञापन",
    "video.badge": "न्यूज़रूम · वीडियो",
    "event.at": "",
    "event.tickets": "टिकट",
  },
};

export function langQuery(lang: SupportedLang): string {
  return lang === "pt" ? "" : `lang=${lang}`;
}

export function withLangParam(url: string, lang: SupportedLang): string {
  if (lang === "pt") return url;
  return `${url}${url.includes("?") ? "&" : "?"}lang=${lang}&tv=2`;
}

export function prefetchArticle(slugOrId: string, lang: SupportedLang): void {
  if (!slugOrId) return;
  const key = ["/api/news/item", slugOrId, lang];
  const url = withLangParam(`/api/news/${encodeURIComponent(slugOrId)}`, lang);
  queryClient.prefetchQuery({
    queryKey: key,
    queryFn: () => fetch(url).then((r) => (r.ok ? r.json() : null)),
    staleTime: 5 * 60 * 1000,
  });
}

export function prefetchCategory(category: NewsCategory, lang: SupportedLang): void {
  if (!category) return;
  const url = withLangParam(`/api/news/category/${category}?page=1&limit=12&sort=recentes`, lang);
  queryClient.prefetchQuery({
    queryKey: ["/api/news/category", category, "recentes", 1, lang],
    queryFn: () => fetch(url).then((r) => r.json()),
    staleTime: 5 * 60 * 1000,
  });
}

export function findCachedArticle(slugOrId: string, lang: SupportedLang): NewsArticle | undefined {
  if (!slugOrId) return undefined;
  const queries = queryClient.getQueryCache().getAll();
  for (const q of queries) {
    if (!Array.isArray(q.queryKey) || !q.queryKey.includes(lang)) continue;
    const data: any = q.state.data;
    if (!data) continue;
    const list: NewsArticle[] | undefined = Array.isArray(data)
      ? data
      : Array.isArray(data?.news)
        ? data.news
        : undefined;
    if (!list) continue;
    const found = list.find(
      (a) => a && (a.id === slugOrId || a.slug === slugOrId)
    );
    if (found) return found;
  }
  return undefined;
}

interface LanguageContextValue {
  lang: SupportedLang;
  setLang: (lang: SupportedLang) => void;
  t: (key: string, vars?: Record<string, string>) => string;
  categoryLabel: (category: string) => string;
  dateLocale: Locale;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function detectFromNavigator(): SupportedLang | null {
  if (typeof navigator === "undefined") return null;
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];
  for (const raw of candidates) {
    const code = String(raw || "").toLowerCase().trim().split("-")[0];
    if (isSupportedLang(code)) return code;
  }
  return null;
}

function getSavedLang(): SupportedLang | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isSupportedLang(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return null;
}

function detectInitialLang(): SupportedLang {
  if (typeof window === "undefined") return "pt";
  // Article URLs always obey ?lang= for SEO/Googlebot and shared links.
  if (window.location.pathname.startsWith("/noticia/")) {
    const param = new URLSearchParams(window.location.search).get("lang");
    return isSupportedLang(param) ? param : "pt";
  }
  const saved = getSavedLang();
  if (saved) return saved;
  // First visit: respect browser language preference (no redirect, SEO-safe)
  const navLang = detectFromNavigator();
  if (navLang) return navLang;
  return "pt";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<SupportedLang>(detectInitialLang);

  const setLang = useCallback((next: SupportedLang) => {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    const url = new URL(window.location.href);
    if (url.pathname.startsWith("/noticia/") && next !== detectInitialLang()) {
      if (next === "pt") url.searchParams.delete("lang");
      else url.searchParams.set("lang", next);
      window.location.assign(url.href);
      return;
    }
    setLangState(next);
  }, []);

  // First visit geo refinement via Vercel IP country header (never overrides user choice or article ?lang=)
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.pathname.startsWith("/noticia/")) return;
    if (getSavedLang()) return;
    if (detectFromNavigator()) return;
    let cancelled = false;
    fetch("/api/geo/lang")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && isSupportedLang(data?.lang)) {
          setLangState(data.lang);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const sync = () => setLangState(detectInitialLang());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    document.documentElement.lang = articleLocales[lang] || "pt-BR";
  }, [lang]);

  const t = useCallback(
    (key: string, vars?: Record<string, string>) => {
      let msg = MESSAGES[lang]?.[key] ?? MESSAGES.pt[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          msg = msg.replace(new RegExp(`\\{${k}\\}`, "g"), v);
        }
      }
      return msg;
    },
    [lang]
  );

  const categoryLabel = useCallback(
    (category: string) => CATEGORY_LABELS[lang]?.[category] ?? CATEGORY_LABELS.pt[category] ?? category,
    [lang]
  );

  return (
    <LanguageContext.Provider
      value={{
        lang,
        setLang,
        t,
        categoryLabel,
        dateLocale: DATE_LOCALES[lang],
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within LanguageProvider");
  }
  return ctx;
}
