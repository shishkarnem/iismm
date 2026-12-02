export const BRAND_EMAIL_LOGO_URL =
  'https://file.pro-talk.ru/tgf/GgMpJwQ9JCkYKlJzP2IIL1oQCjoELjwjXlQcDwcnAwEmWBxnICQCNicIfRQuKjk8BC0sKz8ZWncYRBA2ZRQ-L3MCbjokIDYZDxJpFx5KYQRyUwZnfUh9QmITKSwoPRsZaz8UQS9-KlVEYAI2NikzFBAhdhwVODQ0OlgGWjodH2B7SXdLaGFeUXxjXVA.png';

export const BRAND_EMAIL_HEART_URL =
  'https://file.pro-talk.ru/tgf/GgMpJwQ9JCkYKlJzP2IIL1oQCjoELmkjXlQcKV4mOz9WATxaNjVGNig7MAMPBDEUFBssKzEjWncYRBA2ZRQ_NCwrGRACNghjDyIyayB3JUl-UAZjf09zS2BqUiUEEgAPLyNQWy9CMCpeZT1IDDUrAQMiPR9eLiECD1ABWxkOTi1mSHVKamNYV3NvVFFpag.png';

export interface EmailTemplatePreset {
  id: string;
  label: string;
  subject: string;
  preheader: string;
  bannerTitle: string;
  bodyHtml: string;
  ctaText: string;
  ctaUrl: string;
}

export const EMAIL_PRESETS: EmailTemplatePreset[] = [
  {
    id: 'iismm_brand_standard',
    label: 'Фирменный шаблон ИИSMM (логотипы и градиенты)',
    subject: 'Важные новости и обновления платформы ИИSMM',
    preheader: 'Новые инструменты контента, рассылки и удобной работы с каналами',
    bannerTitle: 'Фирменное обновление платформы ИИSMM',
    bodyHtml:
      '<p>Здравствуйте, {{name}}!</p><p>Делимся свежими возможностями нашей платформы. Мы продолжаем развивать <strong>ИИSMM</strong>, чтобы ведение ваших Telegram-каналов и публикаций было ещё быстрее, красивее и удобнее.</p><ul><li><strong>Единый нейроконструктор:</strong> создание текстов и иллюстраций в едином стиле вашего канала.</li><li><strong>Умный Rich-формат:</strong> коллажи, слайд-шоу, таблицы и интерактивные кнопки без ручной рутины.</li><li><strong>Стабильное расписание:</strong> автоматическая публикация и прозрачная аналитика выходов.</li></ul><blockquote>Загляните в личный кабинет, чтобы попробовать обновлённые инструменты прямо сейчас.</blockquote><p>С теплом и заботой о ваших проектах,<br />команда ИИSMM</p>',
    ctaText: 'Открыть личный кабинет ИИSMM',
    ctaUrl: 'https://iismm.ru/profile'
  },
  {
    id: 'product_update',
    label: 'Обновление платформы ИИSMM',
    subject: 'Новые возможности ИИSMM уже доступны в вашем кабинете',
    preheader: 'Смотрите обновлённые инструменты генерации постов и расписания',
    bannerTitle: 'Большое обновление ИИSMM',
    bodyHtml:
      '<p>Здравствуйте, {{name}}!</p><p>Мы подготовили важные улучшения, которые ускорят работу с вашими Telegram-каналами и сделают оформление публикаций ещё выразительнее.</p><ul><li><strong>Умный редактор Rich:</strong> быстрая вставка коллажей, слайд-шоу и интерактивных кнопок.</li><li><strong>Сценарии автопостинга:</strong> гибкое расписание и стабильная публикация без дублей.</li></ul><p>Загляните в личный кабинет, чтобы протестировать новинки прямо сегодня.</p>',
    ctaText: 'Открыть личный кабинет',
    ctaUrl: 'https://iismm.ru/profile'
  },
  {
    id: 'promo_bonus',
    label: 'Персональное предложение и ИИрки',
    subject: 'Подарок и полезные инструменты для вашего канала',
    preheader: 'Собрали подборку приёмов для роста охватов и вовлечённости',
    bannerTitle: 'Специальное предложение для вас',
    bodyHtml:
      '<p>Привет, {{name}}!</p><p>Хотите выпускать сильный контент регулярно и тратить минимум времени на рутину?</p><blockquote>Попробуйте единый нейроконструктор постов и иллюстраций с сохранением авторского стиля вашего канала.</blockquote><p>Мы всегда на связи и готовы помочь с настройкой первого сценария.</p>',
    ctaText: 'Выбрать тариф или протестировать',
    ctaUrl: 'https://iismm.ru/tarif'
  },
  {
    id: 'digest_news',
    label: 'Дайджест новостей и статей Академии',
    subject: 'Свежие материалы Академии ИИSMM: коротко о главном',
    preheader: 'Практические схемы автопостинга и разборы форматов',
    bannerTitle: 'Дайджест полезных материалов',
    bodyHtml:
      '<p>Здравствуйте, {{name}}!</p><p>В Академии ИИSMM вышли новые пошаговые руководства по настройке каналов, рубрик и визуальных блоков.</p><p>Переходите в раздел обучения — все инструкции открыты бесплатно для пользователей платформы.</p>',
    ctaText: 'Читать Академию ИИSMM',
    ctaUrl: 'https://iismm.ru/academy'
  }
];

function escapeHtmlAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeSafeUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s) return 'https://iismm.ru';
  if (/^https?:\/\//i.test(s)) return s;
  return 'https://iismm.ru';
}

export function sanitizeEmailBodyHtml(rawHtml: string): string {
  return String(rawHtml || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<(iframe|object|embed|base)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|base)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(javascript|vbscript):/gi, '#')
    .replace(/data:text\/html/gi, '#');
}

export function buildFullEmailHtml(params: {
  subject: string;
  preheader?: string;
  bannerTitle?: string;
  heroImageUrl?: string;
  bodyHtml: string;
  ctaText?: string;
  ctaUrl?: string;
  rawHtmlMode?: boolean;
  showBrandLogos?: boolean;
}): string {
  const cleanBody = sanitizeEmailBodyHtml(params.bodyHtml);
  if (params.rawHtmlMode) {
    return cleanBody;
  }

  const safePreheader = escapeHtmlAttr(params.preheader || '');
  const safeBannerTitle = escapeHtmlAttr(params.bannerTitle || params.subject || 'ИИSMM');
  const safeHero = params.heroImageUrl ? sanitizeSafeUrl(params.heroImageUrl) : '';
  const safeCtaText = escapeHtmlAttr(params.ctaText || '');
  const safeCtaUrl = params.ctaUrl ? sanitizeSafeUrl(params.ctaUrl) : '';
  const showBrandLogos = params.showBrandLogos !== false;

  const styledBody = (cleanBody || '<p>Текст рассылки пока не заполнен.</p>')
    .replace(
      /<blockquote>/gi,
      '<blockquote style="margin:16px 0;padding:14px 16px;border-left:4px solid #ec4899;border-radius:0 14px 14px 0;background:linear-gradient(90deg,rgba(224,242,254,0.85),rgba(252,231,243,0.85),rgba(255,237,213,0.85));color:#0f172a;font-size:15px;">'
    )
    .replace(
      /<a\b/gi,
      '<a style="color:#db2777;font-weight:700;text-decoration:underline;"'
    );

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlAttr(params.subject || 'ИИSMM')}</title>
</head>
<body style="margin:0;padding:0;background:linear-gradient(135deg,#e0f2fe 0%,#fce7f3 25%,#ffedd5 50%,#fce7f3 75%,#e0f2fe 100%);font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  ${
    safePreheader
      ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;">${safePreheader}</div>`
      : ''
  }
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="padding:24px 10px;background:linear-gradient(135deg,#e0f2fe 0%,#fce7f3 25%,#ffedd5 50%,#fce7f3 75%,#e0f2fe 100%);">
    <tr>
      <td align="center">
        <!-- Vivid Gradient Frame -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:620px;border-radius:24px;padding:2px;background:linear-gradient(90deg,#38bdf8 0%,#ec4899 25%,#fb923c 50%,#ec4899 75%,#38bdf8 100%);box-shadow:0 10px 30px rgba(236,72,153,0.16);">
          <tr>
            <td>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#ffffff;border-radius:22px;overflow:hidden;">
                <!-- Branded Vivid Gradient Header -->
                <tr>
                  <td style="padding:22px 24px;background:linear-gradient(90deg,#38bdf8 0%,#ec4899 28%,#fb923c 55%,#ec4899 80%,#38bdf8 100%);color:#ffffff;">
                    ${
                      showBrandLogos
                        ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:14px;">
                            <tr>
                              <td valign="middle">
                                <div style="display:inline-block;padding:6px 12px;border-radius:14px;background-color:rgba(255,255,255,0.92);box-shadow:0 2px 8px rgba(15,23,42,0.08);">
                                  <img src="${BRAND_EMAIL_LOGO_URL}" alt="ИИSMM" height="28" style="display:inline-block;height:28px;width:auto;vertical-align:middle;border:0;" />
                                </div>
                              </td>
                              <td align="right" valign="middle">
                                <img src="${BRAND_EMAIL_HEART_URL}" alt="Сердце ИИSMM" width="38" height="38" style="display:inline-block;width:38px;height:38px;border-radius:12px;border:2px solid rgba(255,255,255,0.85);background-color:rgba(255,255,255,0.92);vertical-align:middle;" />
                              </td>
                            </tr>
                          </table>`
                        : `<div style="font-size:15px;font-weight:700;opacity:0.96;margin-bottom:8px;">ИИSMM</div>`
                    }
                    <h1 style="margin:0;font-size:22px;line-height:1.3;font-weight:800;color:#ffffff;">${safeBannerTitle}</h1>
                  </td>
                </tr>
                ${
                  safeHero && /^https?:\/\//i.test(params.heroImageUrl || '')
                    ? `<tr>
                        <td style="padding:0;background-color:#fdf2f8;">
                          <img src="${escapeHtmlAttr(safeHero)}" alt="${safeBannerTitle}" style="display:block;width:100%;max-height:280px;object-fit:cover;border:0;" />
                        </td>
                      </tr>`
                    : ''
                }
                <!-- Inner Transparent Light Gradient Content -->
                <tr>
                  <td style="padding:24px;font-size:15px;line-height:1.65;color:#0f172a;background:linear-gradient(135deg,rgba(224,242,254,0.68) 0%,rgba(252,231,243,0.68) 28%,rgba(255,237,213,0.68) 55%,rgba(252,231,243,0.68) 80%,rgba(224,242,254,0.68) 100%);">
                    <div style="background-color:rgba(255,255,255,0.78);border:1px solid #fbcfe8;border-radius:18px;padding:20px;">
                      ${styledBody}
                      ${
                        safeCtaText && safeCtaUrl
                          ? `<div style="text-align:center;margin:26px 0 6px;">
                              <a href="${escapeHtmlAttr(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;border-radius:14px;background:linear-gradient(90deg,#0ea5e9 0%,#ec4899 30%,#f97316 58%,#ec4899 82%,#0ea5e9 100%);color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;box-shadow:0 4px 14px rgba(236,72,153,0.28);">
                                ${safeCtaText}
                              </a>
                            </div>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
                <!-- Branded Footer with Heart & Main Logo -->
                <tr>
                  <td style="padding:18px 24px;border-top:1px solid #fbcfe8;background:linear-gradient(90deg,rgba(224,242,254,0.9) 0%,rgba(252,231,243,0.9) 30%,rgba(255,237,213,0.9) 55%,rgba(252,231,243,0.9) 80%,rgba(224,242,254,0.9) 100%);font-size:14px;color:#334155;text-align:center;">
                    ${
                      showBrandLogos
                        ? `<div style="margin-bottom:10px;">
                            <img src="${BRAND_EMAIL_HEART_URL}" alt="Сердце ИИSMM" width="24" height="24" style="display:inline-block;width:24px;height:24px;border-radius:8px;vertical-align:middle;margin-right:8px;" />
                            <img src="${BRAND_EMAIL_LOGO_URL}" alt="ИИSMM" height="22" style="display:inline-block;height:22px;width:auto;vertical-align:middle;" />
                          </div>`
                        : ''
                    }
                    <div style="font-size:14px;line-height:1.5;color:#1e293b;font-weight:600;">
                      С заботой о ваших публикациях, команда ИИSMM
                    </div>
                    <div style="font-size:14px;line-height:1.5;color:#475569;margin-top:4px;">
                      <a href="https://iismm.ru" target="_blank" rel="noopener noreferrer" style="color:#db2777;font-weight:700;text-decoration:none;">iismm.ru</a>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
